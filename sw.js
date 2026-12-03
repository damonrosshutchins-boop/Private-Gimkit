importScripts("./config.js?v=8");
importScripts("./work/dynamic.config.js?v=8");
importScripts("./work/dynamic.worker.js?v=8");

const dynamic = new Dynamic();
const AUTH_CACHE = "private-gimkit-auth-v1";
const AUTH_KEY = "private-gimkit-unlocked";
const AUTH_TTL = 12 * 60 * 60 * 1000;
// Keep this list in sync with ALLOWED_REMOTE_HOSTS in bare-worker/worker.js.
// A host missing here is blocked before the worker ever sees it.
const ALLOWED_HOSTS = [
  "gimkit.com",
  "gimkit.net",
  // Gimkit's realtime game servers live on per-game subdomains here. The join
  // page checks HTTP reachability and then opens its gameplay WebSocket, so a
  // missing entry makes Gimkit report that the network blocks its game servers.
  "gimkitconnect.com",
  // Kit cover photos, checked by Gimkit's compatibility page.
  "images.pexels.com",
  "fonts.googleapis.com",
  "fonts.gstatic.com",
];

self.dynamic = dynamic;

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.delete("__dynamic$files"));
});

function routeTarget(value) {
  return self.__dynamic$config.prefix + "route?url=" + encodeURIComponent(value);
}

function encodeTarget(value) {
  return encodeURIComponent(
    value
      .split("")
      .map((character, index) =>
        index % 2
          ? String.fromCharCode(character.charCodeAt(0) ^ 2)
          : character
      )
      .join("")
  );
}

function proxyAttributeUrl(attribute, value) {
  return attribute.toLowerCase() === "src"
    ? self.__dynamic$config.prefix + encodeTarget(value)
    : routeTarget(value);
}

function decodeProxyPath(value) {
  return decodeURIComponent(value)
    .split("")
    .map((character, index) =>
      index % 2
        ? String.fromCharCode(character.charCodeAt(0) ^ 2)
        : character
    )
    .join("");
}

function isValenceLoaderTarget(value) {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "valence.x-network.lol" &&
      url.pathname === "/loader"
    );
  } catch (_) {
    return false;
  }
}

function valenceLoaderPage() {
  const base = self.__PRIVATE_GIMKIT_BASE__ || "/Private-Gimkit/";
  const html =
    '<!doctype html><meta charset="utf-8"><title>Valence loader</title>' +
    '<script>(function(){' +
    'var tier=new URLSearchParams(location.search).get("tier")==="pro"?"pro":"free";' +
    'fetch("' +
    base +
    'valence-bundle.js",{cache:"no-store"})' +
    '.then(function(response){if(!response.ok)throw new Error("HTTP "+response.status);return response.text();})' +
    '.then(function(code){var token=new URLSearchParams(location.search).get("private_token")||"";parent.postMessage({valanceLoader:1,tier:tier,code:code,token:token},"*");})' +
    '.catch(function(error){console.error("Valence loader:",error);try{if(parent.__privateGimkitValenceFailure)parent.__privateGimkitValenceFailure(error&&error.message?error.message:String(error));}catch(e){}});' +
    '})();</script>';
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function targetOriginFor(requestUrl) {
  try {
    const config = self.__dynamic$config;
    const url = new URL(requestUrl);
    const rest = url.pathname.slice(config.prefix.length);
    if (rest === "route") {
      const target = url.searchParams.get("url");
      return target ? new URL(target).origin : null;
    }
    if (!rest || rest.startsWith("caches/")) return null;
    return new URL(decodeProxyPath(rest)).origin;
  } catch (_) {
    return null;
  }
}

function rewriteTargetHtml(response, requestUrl) {
  const type = response.headers.get("content-type") || "";
  if (!type.toLowerCase().includes("text/html")) return response;

  return response.clone().text().then((html) => {
    const prefix = self.__dynamic$config.prefix;
    const targetOrigin = targetOriginFor(requestUrl);
    let rewritten = html.replace(
      /(src|href|action|data)=(["'])(https?:\/\/(?:[^"']*\.)?(?:gimkit\.com|gimkit\.net)(?:\/[^"']*)?)\2/gi,
      (match, attribute, quote, url) =>
        attribute + "=" + quote + proxyAttributeUrl(attribute, url) + quote
    );

    // Gimkit emits root-relative asset URLs such as /assets/index.js. Those
    // would otherwise hit the Pages origin instead of this scoped worker.
    if (targetOrigin) {
      const prefixPath = prefix.replace(/^\//, "");
      rewritten = rewritten.replace(
        /(src|href|action|data)=(["'])\/(?!\/)([^"']*)\2/gi,
        (match, attribute, quote, path) => {
          if (path.startsWith(prefixPath)) return match;
          return (
            attribute +
            "=" +
            quote +
            proxyAttributeUrl(attribute, new URL(path, targetOrigin).href) +
            quote
          );
        }
      );

      // Inline target CSS can also contain root-relative assets.
      rewritten = rewritten.replace(
        /url\(\s*(["']?)\/assets\/([^"')]+)\1\s*\)/gi,
        (match, quote, path) =>
          "url(" +
          quote +
          routeTarget(new URL("/assets/" + path, targetOrigin).href) +
          quote +
          ")"
      );

      // Dynamic rewrites target links into encoded proxy paths. Convert those
      // to the explicit route so stylesheets and modules resolve reliably.
      const encodedLink = new RegExp(
        "(src|href|action|data)=([\"'])" +
          prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") +
          "([^\"']+)\\2",
        "gi"
      );
      rewritten = rewritten.replace(
        encodedLink,
        (match, attribute, quote, rest) => {
          if (
            attribute.toLowerCase() !== "href" ||
            rest.startsWith("route?url=") ||
            rest.startsWith("work/")
          ) {
            return match;
          }
          const target = decodeProxyPath(rest);
          if (!/^https?:/i.test(target)) return match;
          return attribute + "=" + quote + routeTarget(target) + quote;
        }
      );

      const bridge =
        '<script data-private-gimkit-join>(function(){' +
        'window.__privateGimkitJoinBridge=1;' +
        'window.__privateGimkitJoinClicks=0;' +
        'var last="";' +
        'document.addEventListener("input",function(event){' +
        'if(event.target&&event.target.tagName==="INPUT")last=event.target.value;' +
        '},true);' +
        'function submit(event){' +
        'window.__privateGimkitJoinClicks++;' +
        'var input=document.querySelector("input");' +
        'var code=(input&&input.value)||last;' +
        'if(!input||!code)return;' +
        'event.preventDefault();event.stopPropagation();' +
        'try{' +
        'var setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;' +
        'setter.call(input,code);' +
        'input.dispatchEvent(new Event("input",{bubbles:true}));' +
        '}catch(_){}' +
        'input.focus();' +
        'input.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",code:"Enter",keyCode:13,which:13,bubbles:true,cancelable:true}));' +
        '}' +
        'function wire(){' +
        'var list=document.querySelectorAll("div[type=secondary]");' +
        'for(var i=0;i<list.length;i++){' +
        'var control=list[i];' +
        'if(control.__privateWired||control.textContent.trim()!=="Join")continue;' +
        'control.__privateWired=true;' +
        'control.addEventListener("mousedown",submit,true);' +
        'control.addEventListener("click",submit,true);' +
        '}' +
        '}' +
        'new MutationObserver(wire).observe(document.documentElement,{childList:true,subtree:true});' +
        'wire();' +
        '})();</script>';
      const gatewayBase =
        self.__PRIVATE_GIMKIT_BASE__ || "/Private-Gimkit/";
      const cheats =
        '<script data-private-gimkit-cheats data-base="' +
        gatewayBase +
        '" src="' +
        location.origin +
        gatewayBase +
        'cheats.js?v=1" defer></script>';
      rewritten = rewritten.replace(
        /<\/body\s*>/i,
        bridge + cheats + "</body>"
      );
    }

    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(rewritten, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

function rewriteTargetAssetText(response, requestUrl) {
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (
    !type.includes("javascript") &&
    !type.includes("ecmascript") &&
    !type.includes("text/css")
  ) {
    return response;
  }

  const targetOrigin = targetOriginFor(requestUrl);
  if (!targetOrigin) return response;

  return response.clone().text().then((text) => {
    let rewritten = text.replace(
      /(["'`])\/assets\/([^"'`\s]+)\1/g,
      (match, quote, path) =>
        quote +
        self.__dynamic$config.prefix +
        encodeTarget(new URL("/assets/" + path, targetOrigin).href) +
        quote
    );

    if (type.includes("text/css")) {
      rewritten = rewritten.replace(
        /url\(\s*(["']?)\/assets\/([^"')]+)\1\s*\)/gi,
        (match, quote, path) =>
          "url(" +
          quote +
          routeTarget(new URL("/assets/" + path, targetOrigin).href) +
          quote +
          ")"
      );
    }

    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(rewritten, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  });
}

function rewriteTargetResponse(response, requestUrl) {
  if ((response.headers.get("content-type") || "").includes("text/html")) {
    return rewriteTargetHtml(response, requestUrl);
  }
  return rewriteTargetAssetText(response, requestUrl);
}

function allowedHost(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return ALLOWED_HOSTS.some(
      (allowed) => host === allowed || host.endsWith("." + allowed)
    );
  } catch (_) {
    return false;
  }
}

async function requestedTarget(request) {
  const config = self.__dynamic$config;
  if (!config) return null;

  const url = new URL(request.url);
  if (!url.pathname.startsWith(config.prefix)) return null;

  const rest = url.pathname.slice(config.prefix.length);
  if (rest === "route") {
    if (request.method === "GET") return url.searchParams.get("url");
    if (request.method === "POST") {
      try {
        const form = await request.clone().formData();
        return form.get("url");
      } catch (_) {
        return null;
      }
    }
    return null;
  }
  if (!rest || rest.startsWith("caches/")) return null;

  try {
    const decoded = decodeProxyPath(rest);
    if (/^https?:\/\//i.test(decoded)) return decoded;
  } catch (_) {
    // Fall through to Dynamic's decoder for non-absolute paths.
  }

  try {
    return dynamic.url.decode(rest);
  } catch (_) {
    return null;
  }
}

async function unlocked() {
  const cache = await caches.open(AUTH_CACHE);
  const response = await cache.match(AUTH_KEY);
  if (!response) return false;

  try {
    const state = await response.json();
    if (state.expires && state.expires > Date.now()) return true;
  } catch (_) {
    // Old or malformed state must not keep the gate open.
  }

  await cache.delete(AUTH_KEY);
  return false;
}

async function redirectDynamicAsset(event) {
  const config = self.__dynamic$config;
  const rewriter = self.__dynamic;
  if (!config || !rewriter || !rewriter.encoding) return null;

  const prefix = config.prefix;
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith(prefix)) return null;

  const relative = url.pathname.slice(prefix.length);
  if (
    !relative ||
    relative === "route" ||
    relative.startsWith("caches/") ||
    /%2f/i.test(relative)
  ) {
    return null;
  }

  let referrer = event.request.referrer;
  if (!referrer && event.clientId) {
    const client = await self.clients.get(event.clientId);
    if (client) referrer = client.url;
  }
  if (!referrer) return null;

  let target;
  try {
    target = rewriter.url.decode(referrer);
  } catch {
    return null;
  }
  if (!/^https?:\/\//i.test(target)) return null;

  const remote = new URL(relative + url.search, target).href;
  const encoded = rewriter.encoding.encode(remote);
  return Response.redirect(url.origin + prefix + encoded, 302);
}

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "private-gimkit-unlock") return;

  event.waitUntil(
    caches
      .open(AUTH_CACHE)
      .then((cache) =>
        cache.put(
          AUTH_KEY,
          new Response(JSON.stringify({ expires: Date.now() + AUTH_TTL }), {
            headers: { "content-type": "application/json" },
          })
        )
      )
      .then(() => {
        if (event.source && event.source.postMessage) {
          event.source.postMessage({ type: "private-gimkit-unlocked" });
        }
      })
  );
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    (async function () {
      const config = self.__dynamic$config;
      const base = self.__PRIVATE_GIMKIT_BASE__ || "/";
      const pathname = new URL(event.request.url).pathname;
      if (
        pathname === base + "cheats.js" ||
        pathname === base + "valence.js"
      ) {
        // These files belong to the gateway, not the proxied target. A
        // controlled page's subresource requests still reach this worker even
        // when they are outside its navigation scope.
        return fetch(event.request);
      }

      if (pathname === base + "valence-bundle.js") {
        // The vendor loader's iframe is replaced with a gateway page. That
        // page fetches the full Valence bundle through this fixed endpoint so
        // the bundle never needs the proxy's arbitrary-host allowlist.
        if (!(await unlocked())) {
          return new Response("Locked", {
            status: 401,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
        try {
          const upstream = await fetch(
            "https://valence.x-network.lol/free.valence.js",
            { cache: "no-store" }
          );
          return new Response(upstream.body, {
            status: upstream.status,
            headers: {
              "content-type": "application/javascript; charset=utf-8",
              "cache-control": "no-store",
            },
          });
        } catch (_) {
          return new Response("Valence bundle could not be fetched.", {
            status: 502,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
        }
      }

      const target = await requestedTarget(event.request);
      if (target && isValenceLoaderTarget(target)) {
        return valenceLoaderPage();
      }
      if (target && /^https?:\/\//i.test(target) && !allowedHost(target)) {
        return new Response("This proxy is limited to the configured target.", {
          status: 403,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }

      if (
        config &&
        event.request.mode === "navigate" &&
        event.request.url.startsWith(location.origin + config.prefix)
      ) {
        if (!(await unlocked())) {
          return Response.redirect(
            location.origin + self.__PRIVATE_GIMKIT_BASE__ + "index.html",
            302
          );
        }
      }

      const assetRedirect = await redirectDynamicAsset(event);
      if (assetRedirect) return assetRedirect;

      if (await dynamic.route(event)) {
        const response = await dynamic.fetch(event);
        return await rewriteTargetResponse(response, event.request.url);
      }

      return await fetch(event.request);
    })()
  );
});
