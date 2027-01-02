import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRootRouteWithContext, HeadContent, Link, Outlet, Scripts, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";
import { Shell } from "@/components/Shell";
import { StoreProvider } from "@/lib/store";
import { reportLovableError } from "../lib/lovable-error-reporting";
import appCss from "../styles.css?url";

const Message = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => <div className="grid min-h-[60vh] place-items-center px-5 text-center"><div><h1 className="text-2xl font-extrabold">{title}</h1><p className="mt-2 text-soft">{text}</p><div className="mt-5 flex justify-center gap-5 font-semibold text-plum underline">{children}</div></div></div>;
function ErrorComponent({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  useEffect(() => { console.error(error); reportLovableError(error, { boundary: "tanstack_root_error_component" }); }, [error]);
  return <Message title="This page didn't load" text="Try again, or go back to the work list."><button type="button" onClick={() => { void router.invalidate(); reset(); }}>Try again</button><a href="/">Work list</a></Message>;
}
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, { title: "Tarnfield submission triage" },
      { name: "description", content: "Insurance submissions, read, checked and ready for a person to decide." }, { name: "robots", content: "noindex" },
      { property: "og:title", content: "Tarnfield submission triage" }, { property: "og:description", content: "Insurance submissions, read, checked and ready for a person to decide." }, { property: "og:type", content: "website" },
    ],
    links: [
      { rel: "stylesheet", href: appCss }, { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: ({ children }) => <html lang="en"><head><HeadContent /></head><body>{children}<Scripts /></body></html>,
  component: Root,
  notFoundComponent: () => <Message title="Page not found" text="That address doesn't lead anywhere."><Link to="/">Work list</Link></Message>,
  errorComponent: ErrorComponent,
});
function Root() {
  const { queryClient } = Route.useRouteContext();
  return <QueryClientProvider client={queryClient}><StoreProvider><Shell><Outlet /></Shell><Toaster position="top-center" offset={68} visibleToasts={1} duration={2500} toastOptions={{ style: { fontFamily: "inherit", fontSize: 15 } }} /></StoreProvider></QueryClientProvider>;
}
