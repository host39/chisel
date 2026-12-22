import type { FC, ReactNode } from "react";

type LayoutProps = {
  children: ReactNode;
};

export const Layout: FC<LayoutProps> = ({ children }) => {
  return (
    <div className="shell flex min-h-screen justify-center px-5 py-5 sm:px-[3.3vw] sm:py-6">
      <main className="min-w-0 w-full max-w-[1680px]">{children}</main>
    </div>
  );
};
