"""Exercise the production web bundle against an isolated, authenticated Chisel server."""

import argparse
from contextlib import contextmanager
import http.client
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import secrets
import socket
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
import time

from playwright.sync_api import expect, sync_playwright


HOST = "127.0.0.1"
POSTGRES = "postgres:18.6@sha256:e3d24f6906d0760bf4da0dae872415391ededefad23fd471c47dc53b0ddf3c42"
stage = "start browser fixture"


def step(name):
    global stage
    stage = name


def command(*args, env=None):
    return subprocess.check_output(args, env=env, text=True).strip()


@contextmanager
def database():
    password = secrets.token_urlsafe(24)
    container = command(
        "docker", "run", "--rm", "-d", "-p", f"{HOST}::5432", "-e", "POSTGRES_PASSWORD",
        POSTGRES, env={**os.environ, "POSTGRES_PASSWORD": password},
    )
    try:
        for _ in range(120):
            if subprocess.call(
                ["docker", "exec", container, "pg_isready", "-h", HOST, "-U", "postgres"],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            ) == 0:
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("The disposable database did not start.")
        address = command("docker", "port", container, "5432/tcp")
        yield {
            "DB_USER": "postgres", "DB_NAME": "postgres", "DB_HOST": HOST,
            "DB_PORT": address.rsplit(":", 1)[1], "DB_PASSWORD": password, "DB_SSL": "false",
        }
    finally:
        subprocess.run(["docker", "stop", container], stdout=subprocess.DEVNULL, check=True)


@contextmanager
def site(server, dist):
    with socket.socket() as reserve:
        reserve.bind((HOST, 0))
        api_port = reserve.getsockname()[1]

    class Proxy(SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(dist), **kwargs)

        def log_message(self, *_):
            pass

        def forward(self):
            if not self.path.startswith("/api/"):
                return self.send_error(404)
            body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
            headers = {
                name: self.headers[name]
                for name in ("Authorization", "Content-Type", "Origin", "Range")
                if name in self.headers
            }
            conn = http.client.HTTPConnection(HOST, api_port, timeout=160)
            try:
                conn.request(self.command, self.path[4:], body or None, headers)
                response = conn.getresponse()
                data = response.read()
                self.send_response(response.status)
                for name in ("Content-Type", "Content-Range", "Cache-Control"):
                    if response.getheader(name):
                        self.send_header(name, response.getheader(name))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                conn.close()

        do_POST = do_PUT = do_PATCH = do_DELETE = forward

        def do_GET(self):
            if self.path.startswith("/api/"):
                return self.forward()
            if not Path(self.translate_path(self.path)).is_file():
                self.path = "/index.html"
            return super().do_GET()

    with database() as db, TemporaryDirectory() as work, ThreadingHTTPServer((HOST, 0), Proxy) as proxy:
        origin = f"http://{HOST}:{proxy.server_port}"
        token = secrets.token_urlsafe(24)
        env = {
            **db, "ENVIRONMENT": "local", "HOST": HOST, "PORT": str(api_port),
            "AUTO_MIGRATE": "true", "AUTH_PUBLIC_URL": origin, "AUTH_METHODS": "password",
            "AUTH_ENCRYPTION_KEY": secrets.token_urlsafe(32), "AUTH_SETUP_TOKEN": token,
            "AUTH_OPAQUE_SETUP": command(server, "generate-auth-setup"),
        }
        with subprocess.Popen(
            [server], cwd=work, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        ) as api:
            try:
                for _ in range(120):
                    if api.poll() is not None:
                        raise RuntimeError("The disposable API exited.")
                    try:
                        with socket.create_connection((HOST, api_port), timeout=0.2):
                            break
                    except OSError:
                        time.sleep(0.5)
                else:
                    raise RuntimeError("The disposable API did not start.")
                Thread(target=proxy.serve_forever, daemon=True).start()
                try:
                    yield origin, token
                finally:
                    proxy.shutdown()
            finally:
                api.terminate()
                try:
                    api.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    api.kill()


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def menu(page, action):
    page.locator('summary[aria-label="More Options"]').click()
    button(page.locator(".tool-menu"), action).click()


def sign_in(page, password, setup=None):
    page.locator("[name=username]").fill("browserowner")
    page.locator("[name=password]").fill(password)
    if setup:
        page.locator("[name=setupToken]").fill(setup)
    button(page, "Create Owner Account" if setup else "Sign In").click()


def read_gallery(page, origin, status):
    # Returning from Settings refreshes the covers through the normal authenticated client.
    with page.expect_response(f"{origin}/api/encrypted") as response:
        page.get_by_role("link", name="Your Homes", exact=True).click()
    assert response.value.status == status, "Unexpected gallery refresh status."


def expire_tab(page, origin, key):
    # End only this fixture tab's server session. Its client learns about it on the next read.
    status = page.evaluate("""async key => {
        const { token } = JSON.parse(sessionStorage.getItem(key));
        const reply = await fetch('/api/auth/logout', {
            method: 'POST', headers: { Authorization: 'Bearer ' + token }, redirect: 'error'
        });
        return reply.status;
    }""", key)
    assert status == 204, "Could not revoke this tab's sign-in."
    read_gallery(page, origin, 401)
    expect(page.locator("[name=username]")).to_be_visible()
    assert page.evaluate("key => sessionStorage.getItem(key) === null", key)


def check_photo_credit(page):
    step("check the saved maker after changing the image connection")
    connection = {"provider": "Example Images", "model": "studio"}

    def capabilities(route):
        route.fulfill(json={"data": {"chat": None, "vision": None, "image": connection}})

    def photograph(route):
        request = route.request.post_data_json
        route.fulfill(json={"data": {
            "room": request["room"], "side": request["side"], "image": pixel,
            "provider": "Example Images", "requestedModel": "studio", "servedModel": "studio-v2",
        }})

    # Stub just the AI endpoints. The saved images use the real encrypted store.
    pixel = page.evaluate("document.createElement('canvas').toDataURL().split(',')[1]")
    page.route("**/api/ai/capabilities", capabilities)
    page.route("**/api/encrypted/ai/photograph", photograph)
    page.reload()
    button(page, "Search").click()
    page.get_by_role("textbox", name="Search", exact=True).fill("Living")
    page.locator("button.result").filter(has_text="Living, facing north").first.click()
    credit = page.locator(".photo-facts p.caption").filter(has_text="Seams and small details")
    expect(credit).to_contain_text("Built-in example")
    button(page, "Facing south").click()
    expect(page.locator(".make-photo")).to_contain_text("studio on Example Images")
    button(page, "Make AI Photo").click()
    button(page, "Send It").click()
    expect(credit).to_contain_text("studio-v2 on Example Images")

    connection = {"provider": "Other Images", "model": "canvas"}
    page.reload()
    expect(credit).to_contain_text("studio-v2 on Example Images")
    button(page, "Facing east").click()
    expect(page.locator(".make-photo")).to_contain_text("canvas on Other Images")
    button(page, "Facing north").click()
    expect(credit).to_contain_text("Built-in example")
    page.unroute("**/api/encrypted/ai/photograph", photograph)
    page.unroute("**/api/ai/capabilities", capabilities)
    page.get_by_role("link", name="Back To The Home").click()
    expect(page.get_by_role("heading", name="Bengaluru 4 BHK")).to_be_visible()
    print("Saved photo attribution and built-in sample passed.", flush=True)


def check_wall_opening(page):
    step("import a full-wall passage with a fractional SVG scale")
    # A 73-unit door gives 800/73 mm per unit. The balcony starts away from the origin.
    svg = b"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 500">
      <path stroke="#333" fill="none" d="M0 0H701V400H0ZM350 0V400"/>
      <text x="100" y="200">Bedroom</text><text x="500" y="200">Balcony</text>
      <line x1="50" y1="400" x2="123" y2="400" data-kind="door"/>
      <line x1="350" y1="0" x2="701" y2="0" data-kind="passage"/>
    </svg>"""
    page.locator("button.new-home").click()
    page.locator('dialog input[name="name"]').fill("Balcony plan")
    page.get_by_label("Choose floor plan").set_input_files(
        {"name": "balcony.svg", "mimeType": "image/svg+xml", "buffer": svg}
    )
    button(page, "Read My Plan").click()
    expect(page.get_by_text("The scale is a guess. Balcony", exact=False)).to_be_visible()
    button(page, "Keep 3.85 m").click()
    button(page, "Build My Home").click()
    expect(page.get_by_role("heading", name="Balcony plan")).to_be_visible()
    print("Fractional SVG import and full-wall passage passed.", flush=True)


def exercise(browser, origin, setup):
    expect.set_options(timeout=60000)
    password = secrets.token_urlsafe(24) + "A4!"
    context = browser.new_context(viewport={"width": 1480, "height": 980}, service_workers="block")
    context.set_default_timeout(60000)
    step("owner setup and saved home reload")
    first = context.new_page()
    first.goto(origin)
    sign_in(first, password, setup)
    button(first, "Try Bengaluru 4 BHK").click()
    expect(first.get_by_role("heading", name="Bengaluru 4 BHK")).to_be_visible()
    nested = first.url
    first.reload()
    expect(first.get_by_role("heading", name="Bengaluru 4 BHK")).to_be_visible()
    assert first.url == nested
    print("Owner setup and nested reload passed.", flush=True)

    step("show the shared room heights on the plan page")
    first.goto(f"{nested}/plan")
    expect(first.get_by_text("Ceiling 2.70 m", exact=True)).to_be_visible()
    expect(first.get_by_text("Doors 2.10 m high, window sills 0.90 m", exact=True)).to_be_visible()
    first.goto(nested)
    print("Shared room heights on the plan page passed.", flush=True)

    check_photo_credit(first)

    step("switch access in both directions")
    menu(first, "Settings")
    button(first, "Change").click()
    first.locator("[name=password]").fill(password)
    button(first, "Make My Recovery Key").click()
    first.locator("[name=last]").fill(first.locator("output.recovery-key").inner_text().strip().split("-")[-1])
    button(first, "Use Only My Devices").click()
    expect(first.locator("strong").filter(has_text="Only my devices can open it")).to_be_visible()
    first.reload()
    expect(first.locator("strong").filter(has_text="Only my devices can open it")).to_be_visible()
    button(first, "Change").click()
    button(first, "Allow Server Access").click()
    expect(first.locator("strong").filter(has_text="The server can open my data")).to_be_visible()
    print("Both access changes and device-only reload passed.", flush=True)

    # Check only the existence of the wrapped key in the pinned RSAuth IndexedDB store.
    kept = """server => new Promise((resolve, reject) => {
        const request = indexedDB.open('rsauth', 1);
        request.onerror = () => reject(new Error('Cannot read the kept-key store.'));
        request.onsuccess = () => {
            const db = request.result;
            const entry = db.transaction('kept').objectStore('kept').get(server);
            entry.onsuccess = () => { resolve(Boolean(entry.result?.sealed)); db.close(); };
            entry.onerror = () => { db.close(); reject(new Error('Cannot check the kept key.')); };
        };
    })"""
    step("open a second tab without ending the active one")
    first.wait_for_function(kept, arg=f"{origin}/api")
    second = context.new_page()
    second.goto(origin)
    expect(second.locator("[name=username]")).to_be_visible()
    assert first.evaluate(kept, f"{origin}/api"), "An unsigned tab deleted the shared key."
    expect(first.locator("strong").filter(has_text="The server can open my data")).to_be_visible()
    sign_in(second, password)
    expect(second.locator("a.home-card").filter(has_text="Bengaluru 4 BHK")).to_be_visible()
    key = f"chisel.session.{origin}/api"
    first_token, second_token = (
        page.evaluate("key => JSON.parse(sessionStorage.getItem(key)).token", key)
        for page in [first, second]
    )
    assert first_token != second_token, "Independent tabs should have separate sessions."
    step("sign out and revoke both sessions")
    menu(second, "Sign Out")
    for page in [first, second]:
        expect(page.locator("[name=username]")).to_be_visible()
    for token in [first_token, second_token]:
        for _ in range(60):
            response = context.request.get(
                f"{origin}/api/auth/me", headers={"Authorization": f"Bearer {token}"}
            )
            if response.status == 401:
                break
            time.sleep(0.1)
        else:
            raise AssertionError("A signed-out tab's server session was not revoked.")
    first.wait_for_function(f"async server => !(await ({kept})(server))", arg=f"{origin}/api")
    for page in [first, second]:
        page.reload()
        expect(page.locator("[name=username]")).to_be_visible()
    print("Independent tabs, server revocation, and kept-key deletion passed.", flush=True)

    step("expire one sign-in while the other tab stays active")
    sign_in(first, password)
    expect(first.locator("strong").filter(has_text="The server can open my data")).to_be_visible()
    sign_in(second, password)
    card = second.locator("a.home-card").filter(has_text="Bengaluru 4 BHK")
    expect(card).to_be_visible()
    menu(second, "Settings")
    expect(second.locator("strong").filter(has_text="The server can open my data")).to_be_visible()
    first.wait_for_function(kept, arg=f"{origin}/api")
    expire_tab(first, origin, key)
    read_gallery(second, origin, 200)
    expect(card).to_be_visible()
    assert second.evaluate(kept, f"{origin}/api"), "One expired tab deleted the shared key."

    step("expire the last sign-in and forget the kept key")
    menu(second, "Settings")
    expect(second.locator("strong").filter(has_text="The server can open my data")).to_be_visible()
    expire_tab(second, origin, key)
    second.wait_for_function(f"async server => !(await ({kept})(server))", arg=f"{origin}/api")
    print("Independent session expiry and last-tab key deletion passed.", flush=True)

    step("sign in to import an SVG plan")
    sign_in(second, password)
    expect(second.locator("a.home-card").filter(has_text="Bengaluru 4 BHK")).to_be_visible()
    check_wall_opening(second)
    step("open an unsigned tab after the last active tab closes")
    second.wait_for_function(kept, arg=f"{origin}/api")
    second.close()
    second = context.new_page()
    second.goto(origin)
    expect(second.locator("[name=username]")).to_be_visible()
    assert not second.evaluate(kept, f"{origin}/api"), "The last tab left a kept key after startup."

    step("explain a sign-in server failure")
    second.route(
        "**/api/auth/opaque/login/start",
        lambda route: route.fulfill(status=500, json={"error": "Internal server error"}),
    )
    sign_in(second, password)
    expect(second.get_by_role("alert", name="")).to_contain_text("The server couldn’t complete")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("server", type=lambda p: str(Path(p).resolve(strict=True)))
    parser.add_argument("dist", type=lambda p: Path(p).resolve(strict=True))
    args = parser.parse_args()
    try:
        with site(args.server, args.dist) as (origin, setup), sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv("BROWSER_EXECUTABLE"))
            try:
                exercise(browser, origin, setup)
            finally:
                browser.close()
    except Exception as error:
        raise SystemExit(f"Browser check failed during {stage} ({type(error).__name__}).") from None
