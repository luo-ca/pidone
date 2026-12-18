import type { ModelListRequest } from "../shared/model-settings.js";

type ListAddress = Pick<ModelListRequest, "protocol" | "baseUrl">;

function normalizedBaseUrl(baseUrl: string): URL {
  const url = new URL(baseUrl);
  url.pathname = url.pathname.replace(/\/+$/, "");
  return url;
}

export function modelListTarget(address: ListAddress): URL {
  const url = normalizedBaseUrl(address.baseUrl);
  const prefix = url.pathname === "/" ? "" : url.pathname;
  const version = address.protocol === "anthropic" && !prefix.endsWith("/v1") ? "/v1" : "";
  url.pathname = `${prefix}${version}/models`;
  return url;
}

export function sameModelListDestination(saved: ListAddress, draft: ListAddress, target: URL): boolean {
  return normalizedBaseUrl(saved.baseUrl).href === normalizedBaseUrl(draft.baseUrl).href
    && modelListTarget(saved).href === target.href;
}
