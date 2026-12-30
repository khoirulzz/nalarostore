import {
  Link as RouterLink,
  useLocation,
  useNavigate as useRouterNavigate,
  type LinkProps,
  type NavigateOptions,
} from "react-router-dom";

/** Preserve the scoped admin context only inside the same store preview. */
export function previewDestination(to: string, pathname: string, search: string) {
  const preview = /^\/preview\/([^/]+)(?:\/|$)/.exec(pathname);
  const sid = new URLSearchParams(search).get("adminStore");
  if (!preview || sid !== preview[1]) return to;
  const url = new URL(to, "https://local.invalid");
  if (url.origin !== "https://local.invalid") return to;
  const root = "/preview/" + sid;
  if (url.pathname !== root && !url.pathname.startsWith(root + "/")) return to;
  url.searchParams.set("adminStore", sid);
  return url.pathname + url.search + url.hash;
}

export function Link({ to, ...props }: LinkProps) {
  const { pathname, search } = useLocation();
  return <RouterLink {...props} to={typeof to === "string" ? previewDestination(to, pathname, search) : to} />;
}

export function useNavigate() {
  const navigate = useRouterNavigate();
  const { pathname, search } = useLocation();
  return (to: string, options?: NavigateOptions) =>
    navigate(previewDestination(to, pathname, search), options);
}
