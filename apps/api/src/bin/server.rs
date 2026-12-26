//! HTTP server and one-shot maintenance commands.

use std::io::{self, Write};
use std::process::ExitCode;
use std::time::Duration;

use chisel_api::helpers::bootstrap::{ApiContext, purge};
use chisel_api::helpers::serve::{Limits, serve as serve_app};
use chisel_core::BoxError;
use chisel_database::operations::migrate;
use chisel_database::{DbConfig, Env, EnvParser, create_pool};
use rsauth::EncryptionConfig;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> Result<ExitCode, BoxError> {
    let mut args = std::env::args_os().skip(1);
    match (args.next(), args.next()) {
        (None, None) => Ok(run().await),
        (Some(command), None) if command == "migrate" => Ok(migrate::execute().await),
        (Some(command), None) if command == "reseal" => reseal().await,
        (Some(command), None) if command == "generate-auth-setup" => {
            writeln!(io::stdout().lock(), "{}", rsauth::opaque::generate_setup())?;
            Ok(ExitCode::SUCCESS)
        }
        _ => Err("usage: server [migrate | reseal | generate-auth-setup]".into()),
    }
}

/// Run separately from startup, once every writer uses the new key.
async fn reseal() -> Result<ExitCode, BoxError> {
    // RSAuth skips busy rows. Bound retries when a writer keeps a lock.
    const MAX_PASSES: u32 = 5;

    let env = Env::load();
    let mut parser = EnvParser::new(&env);
    let current = parser.required("AUTH_ENCRYPTION_KEY");
    let previous = parser.required("AUTH_ENCRYPTION_KEY_PREVIOUS");
    parser.finish("api.config.env.invalid")?;
    let encryption = EncryptionConfig::new(current)?.previous(previous)?;
    let sealer = rsauth::sealer(&encryption, "chisel");
    let pool = create_pool(&DbConfig::parse(&env)?);

    for pass in 1..=MAX_PASSES {
        // RSAuth includes names and server-held vault keys. Chisel records use account keys.
        let report = rsauth::reseal(&pool, &sealer, &[])
            .await
            .map_err(|_| "api.reseal.failed Check the database and keep both keys.")?;
        writeln!(
            io::stdout().lock(),
            "pass={pass} resealed={} unreadable={} remaining={}",
            report.resealed,
            report.unreadable,
            report.remaining
        )?;
        if report.finished() {
            return Ok(ExitCode::SUCCESS);
        }
        if report.unreadable > 0 {
            return Err(
                "api.reseal.unreadable Keep both keys and verify the configured pair.".into(),
            );
        }
        if pass < MAX_PASSES {
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }
    Err("api.reseal.incomplete Keep both keys and retry after pending writes finish.".into())
}

async fn run() -> ExitCode {
    let context = match ApiContext::create().await {
        Ok(context) => context,
        Err(error) => {
            #[expect(
                clippy::print_stderr,
                reason = "the logger is not installed yet, so stderr is the only output"
            )]
            {
                eprintln!("api.server.start.failed {error}");
            }
            return ExitCode::FAILURE;
        }
    };

    match serve(context).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            tracing::error!(error = %error, "api.server.failed");
            ExitCode::FAILURE
        }
    }
}

async fn serve(context: ApiContext) -> Result<(), BoxError> {
    let ApiContext {
        config,
        app,
        db,
        auth,
    } = context;
    let listener = TcpListener::bind((config.host.as_str(), config.port)).await?;
    tracing::info!(
        host = config.host,
        port = config.port,
        environment = %config.environment,
        "api.server.listening"
    );

    let purging = tokio::spawn(purge(auth));
    serve_app(listener, app, Limits::default(), shutdown()).await?;
    purging.abort();

    db.close().await;
    tracing::info!("api.server.stopped");
    Ok(())
}

/// Resolves on Ctrl+C or SIGTERM so in-flight requests can finish.
async fn shutdown() {
    let interrupt = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(error) => {
                tracing::warn!(error = %error, "api.server.signal.unavailable");
                std::future::pending::<()>().await;
            }
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        () = interrupt => tracing::info!(signal = "SIGINT", "api.server.shutdown"),
        () = terminate => tracing::info!(signal = "SIGTERM", "api.server.shutdown"),
    }
}
