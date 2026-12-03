/*
 * Valence cheat loader for the private Gimkit proxy.
 *
 * The old paste-and-run JavaScript injector has been removed. This file only
 * provides a warning-gated button that loads the vendor-supplied valence.js
 * file. Nothing is loaded until the user opens the dialog, ticks the warning
 * acknowledgement, and presses the load button.
 *
 * Valence is third-party code from X-Network. It runs unsandboxed in the
 * proxied page with access to the Gimkit session. Using cheats can get an
 * account banned, reset, or permanently lost.
 */
(function () {
  "use strict";

  if (window.__privateGimkitValenceUiLoaded) return;
  window.__privateGimkitValenceUiLoaded = true;

  var TAG = "private-gimkit-valence-v1";
  var script =
    document.currentScript ||
    document.querySelector("script[data-private-gimkit-cheats]");
  // The proxied Gimkit document can contain a <base> pointing at
  // https://www.gimkit.com/. Use an absolute gateway URL so valence.js is
  // never resolved against Gimkit's origin.
  var base = location.origin + "/Private-Gimkit/";

  if (script) {
    var dataBase = script.getAttribute("data-base");
    try {
      base = new URL(dataBase || ".", script.src).href;
    } catch (_) {
      // Keep the gateway-origin default if the script URL is unavailable.
    }
  }
  if (base.charAt(base.length - 1) !== "/") base += "/";

  var host;
  var root;
  var dialog;
  var trigger;
  var loadButton;
  var confirmBox;
  var status;
  var closeButton;
  var cancelButton;

  function setStatus(text, isError) {
    if (!status) return;
    status.textContent = text;
    status.style.color = isError ? "#ff9aa6" : "#aab4d4";
  }

  function showDialog() {
    if (!dialog) return;
    confirmBox.checked = false;
    loadButton.disabled = true;
    loadButton.textContent = "Load Valence";
    setStatus("", false);
    dialog.hidden = false;
    confirmBox.focus();
  }

  function hideDialog() {
    if (!dialog) return;
    dialog.hidden = true;
    if (trigger) trigger.focus();
  }

  // Valence's bootstrap only accepts the loader message when event.origin is
  // its vendor origin. The gateway serves the loader itself (see sw.js), so
  // present that one message with the origin the bootstrap expects. The
  // message must carry the one-time token appended to the loader iframe URL,
  // so an unrelated window cannot trigger the code-eval path.
  function installValenceMessageBridge() {
    if (window.__privateGimkitValenceBridgeInstalled) {
      return function () {};
    }
    var token =
      (window.crypto && window.crypto.randomUUID && window.crypto.randomUUID()) ||
      String(Date.now()) + Math.random().toString(36).slice(2);
    window.__privateGimkitValenceToken = token;

    function addLoaderToken(value) {
      if (
        typeof value !== "string" ||
        value.indexOf("valence.x-network.lol/loader") === -1 ||
        value.indexOf("private_token=") !== -1
      ) {
        return value;
      }
      return (
        value +
        (value.indexOf("?") === -1 ? "?" : "&") +
        "private_token=" +
        encodeURIComponent(token)
      );
    }

    var iframeSrcDescriptor = Object.getOwnPropertyDescriptor(
      HTMLIFrameElement.prototype,
      "src"
    );
    var patchedSrcDescriptor = {
      configurable: true,
      enumerable: iframeSrcDescriptor.enumerable,
      get: iframeSrcDescriptor.get,
      set: function (value) {
        return iframeSrcDescriptor.set.call(this, addLoaderToken(value));
      },
    };
    Object.defineProperty(HTMLIFrameElement.prototype, "src", patchedSrcDescriptor);

    var originalSetAttribute = Element.prototype.setAttribute;
    var patchedSetAttribute = function (name, value) {
      if (
        this instanceof HTMLIFrameElement &&
        String(name).toLowerCase() === "src"
      ) {
        value = addLoaderToken(value);
      }
      return originalSetAttribute.call(this, name, value);
    };
    Element.prototype.setAttribute = patchedSetAttribute;

    var originalAdd = window.addEventListener;
    var originalRemove = window.removeEventListener;
    var wrappedByOriginal = new Map();
    var loaderListener = null;

    function trustedLoaderMessage(event) {
      return !!(
        window.__privateGimkitValenceToken &&
        event.origin === location.origin &&
        event.data &&
        event.data.token === window.__privateGimkitValenceToken
      );
    }

    var patchedAdd = function (type, listener, options) {
      if (type !== "message" || typeof listener !== "function") {
        return originalAdd.call(this, type, listener, options);
      }
      if (listener.__privateGimkitValenceWrapped) {
        return originalAdd.call(this, type, listener, options);
      }

      if (!loaderListener) loaderListener = listener;
      var wrapped = wrappedByOriginal.get(listener);
      if (!wrapped) {
        wrapped = function (event) {
          if (
            listener === loaderListener &&
            event &&
            event.data &&
            event.data.valanceLoader &&
            trustedLoaderMessage(event)
          ) {
            return listener.call(this, {
              data: event.data,
              origin: "https://valence.x-network.lol",
              source: event.source,
              ports: event.ports,
              target: event.target,
              currentTarget: event.currentTarget,
              type: event.type,
              preventDefault: function () {},
              stopPropagation: function () {},
              stopImmediatePropagation: function () {},
            });
          }
          return listener.call(this, event);
        };
        wrapped.__privateGimkitValenceWrapped = true;
        wrappedByOriginal.set(listener, wrapped);
      }
      return originalAdd.call(this, type, wrapped, options);
    };

    var patchedRemove = function (type, listener, options) {
      if (type === "message" && listener) {
        var wrapped = wrappedByOriginal.get(listener);
        if (wrapped) return originalRemove.call(this, type, wrapped, options);
      }
      return originalRemove.call(this, type, listener, options);
    };

    window.addEventListener = patchedAdd;
    window.removeEventListener = patchedRemove;
    window.__privateGimkitValenceBridgeInstalled = true;

    return function restore() {
      if (window.addEventListener === patchedAdd) {
        window.addEventListener = originalAdd;
      }
      if (window.removeEventListener === patchedRemove) {
        window.removeEventListener = originalRemove;
      }
      if (
        Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "src")
          .set === patchedSrcDescriptor.set
      ) {
        Object.defineProperty(HTMLIFrameElement.prototype, "src", iframeSrcDescriptor);
      }
      if (Element.prototype.setAttribute === patchedSetAttribute) {
        Element.prototype.setAttribute = originalSetAttribute;
      }
      window.__privateGimkitValenceBridgeInstalled = false;
    };
  }

  function loadValence() {
    if (!loadButton || loadButton.disabled) return;
    loadButton.disabled = true;
    loadButton.textContent = "Loading…";
    setStatus("Loading the Valence bundle…", false);

    var restoreMessageBridge = installValenceMessageBridge();
    window.__privateGimkitValenceFailure = function (message) {
      setStatus(
        "Valence could not load: " + (message || "the vendor request failed."),
        true
      );
      loadButton.disabled = false;
      loadButton.textContent = "Retry Valence";
    };
    var tag = document.createElement("script");
    tag.src = base + "valence.js?v=1";
    tag.async = true;
    tag.setAttribute("data-private-gimkit-valence", TAG);
    var restoreTimer = setTimeout(restoreMessageBridge, 60000);
    tag.onload = function () {
      setStatus(
        "Valence loaded. If its menu does not appear, the game may not be supported yet.",
        false
      );
      loadButton.textContent = "Loaded";
      setTimeout(hideDialog, 1800);
    };
    tag.onerror = function () {
      clearTimeout(restoreTimer);
      restoreMessageBridge();
      setStatus(
        "Valence could not load. Check your connection, then try again.",
        true
      );
      loadButton.disabled = false;
      loadButton.textContent = "Retry Valence";
    };

    (document.head || document.documentElement).appendChild(tag);
  }

  function build() {
    host = document.createElement("div");
    host.id = "private-gimkit-valence-host";
    host.setAttribute("data-private-gimkit-valence-ui", "");
    root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      "<style>" +
      ":host{all:initial}" +
      "*,*::before,*::after{box-sizing:border-box}" +
      ".host-layer{position:fixed;inset:0;z-index:2147483647;pointer-events:none;" +
      "font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}" +
      ".trigger{position:fixed;top:14px;right:14px;pointer-events:auto;display:flex;" +
      "align-items:center;gap:7px;padding:8px 11px 8px 13px;border:1px solid #6d4b55;border-radius:999px;" +
      "background:#1b1117;color:#ffe7ea;box-shadow:0 8px 24px rgba(0,0,0,.4);" +
      "font-family:inherit;font-size:12px;font-weight:800;line-height:1.1;letter-spacing:.02em;cursor:pointer}" +
      ".trigger:hover{background:#2a1720;border-color:#c86b7b}" +
      ".trigger:focus-visible,.dialog button:focus-visible,.dialog input:focus-visible{" +
      "outline:2px solid #ff9aa6;outline-offset:2px}" +
      ".trigger svg{width:14px;height:14px;flex:none}" +
      ".risk{padding:2px 5px;border-radius:4px;background:#ff9aa6;color:#2b0b10;font-size:8px;" +
      "font-weight:900;letter-spacing:.06em}" +
      ".backdrop{position:fixed;inset:0;z-index:2147483647;pointer-events:auto;display:grid;" +
      "place-items:center;padding:18px;background:rgba(4,6,12,.76);backdrop-filter:blur(4px)}" +
      ".backdrop[hidden]{display:none!important}" +
      ".dialog{width:min(455px,100%);max-height:calc(100vh - 36px);overflow:auto;border:1px solid #4a3340;" +
      "border-radius:16px;background:#17131c;color:#f5f7ff;box-shadow:0 30px 90px rgba(0,0,0,.65);" +
      "padding:20px;font-family:inherit;font-size:14px;line-height:1.55}" +
      ".head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:8px}" +
      ".dialog h2{margin:0;font-family:inherit;font-size:18px;font-weight:850;line-height:1.25;letter-spacing:-.02em}" +
      ".close{flex:none;width:28px;height:28px;border:1px solid #4a3340;border-radius:8px;background:#211823;" +
      "color:#e5cbd1;font-family:inherit;font-size:18px;font-weight:700;line-height:1;cursor:pointer}" +
      ".close:hover{background:#33202b}" +
      ".dialog p{margin:0 0 11px;color:#d4c6cd}" +
      ".danger{border:1px solid rgba(255,154,166,.38);border-radius:10px;background:rgba(255,154,166,.09);" +
      "padding:11px 12px;color:#ffd4da;font-size:12.5px;line-height:1.55;margin:0 0 12px}" +
      ".danger strong{color:#ff9aa6}" +
      ".risk-list{margin:0 0 13px;padding-left:20px;color:#c9bac2;font-size:12.5px;line-height:1.55}" +
      ".risk-list li{margin:0 0 5px}" +
      ".confirm{display:flex;align-items:flex-start;gap:9px;margin:0 0 13px;color:#f0dfe4;" +
      "font-size:12.5px;line-height:1.5;cursor:pointer}" +
      ".confirm input{flex:none;width:16px;height:16px;margin:2px 0 0;accent-color:#ff9aa6;cursor:pointer}" +
      ".actions{display:flex;gap:8px}" +
      ".actions button{flex:1;pointer-events:auto;padding:10px 12px;border-radius:9px;cursor:pointer;" +
      "font-family:inherit;font-size:12px;font-weight:800;line-height:1.2}" +
      ".load{border:0;background:#ff9aa6;color:#2b0b10}" +
      ".load:hover{background:#ffb3bd}.load:disabled{opacity:.45;cursor:not-allowed}" +
      ".cancel{border:1px solid #4a3340;background:#211823;color:#e5cbd1}" +
      ".cancel:hover{background:#33202b}" +
      ".status{min-height:17px;margin:10px 0 0;color:#aab4d4;font-family:ui-monospace,Menlo,Consolas,monospace;" +
      "font-size:11px;line-height:1.45;overflow-wrap:anywhere}" +
      "</style>" +
      '<div class="host-layer">' +
      '<button class="trigger" type="button" data-open aria-label="Open the Valence cheat loader. Account ban risk.">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/>' +
      "</svg><span>Valence</span><span class=\"risk\">BAN RISK</span></button>" +
      '<div class="backdrop" data-dialog hidden>' +
      '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="private-gimkit-valence-title">' +
      '<div class="head"><h2 id="private-gimkit-valence-title">Load Valence cheats?</h2>' +
      '<button class="close" type="button" data-close aria-label="Close warning">&times;</button></div>' +
      "<p>This loads <strong>Valence</strong>, a third-party Gimkit cheat from X-Network, into this page. It does not run until you confirm below.</p>" +
      '<div class="danger"><strong>Using cheats can get your Gimkit account banned, reset, or permanently lost.</strong> ' +
      "Do not use an account you care about. There is no undo.</div>" +
      '<ul class="risk-list">' +
      "<li>Valence runs unsandboxed and can read or change anything this Gimkit page can access, including your session.</li>" +
      "<li>It loads remote code from X-Network. This site does not control or audit that code.</li>" +
      "<li>Cheating violates Gimkit's rules. Enforcement can wipe progress or terminate the account.</li>" +
      "</ul>" +
      '<label class="confirm"><input type="checkbox" data-confirm> ' +
      "<span>I understand the account risk and want to load Valence anyway.</span></label>" +
      '<div class="actions"><button class="cancel" type="button" data-cancel>Cancel</button>' +
      '<button class="load" type="button" data-load disabled>Load Valence</button></div>' +
      '<p class="status" data-status role="status" aria-live="polite"></p>' +
      "</div></div></div>";

    document.documentElement.appendChild(host);

    trigger = root.querySelector("[data-open]");
    dialog = root.querySelector("[data-dialog]");
    loadButton = root.querySelector("[data-load]");
    confirmBox = root.querySelector("[data-confirm]");
    status = root.querySelector("[data-status]");
    closeButton = root.querySelector("[data-close]");
    cancelButton = root.querySelector("[data-cancel]");

    trigger.addEventListener("click", showDialog);
    closeButton.addEventListener("click", hideDialog);
    cancelButton.addEventListener("click", hideDialog);
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) hideDialog();
    });
    confirmBox.addEventListener("change", function () {
      loadButton.disabled = !confirmBox.checked;
    });
    loadButton.addEventListener("click", loadValence);

    root.addEventListener("keydown", function (event) {
      if (event.key !== "Escape" || dialog.hidden) return;
      event.preventDefault();
      hideDialog();
    });

    // Keep the loader UI from triggering Gimkit's own handlers.
    ["click", "mousedown", "keydown", "keyup"].forEach(function (type) {
      host.addEventListener(type, function (event) {
        event.stopPropagation();
      });
    });
  }

  if (document.body) {
    build();
  } else {
    document.addEventListener("DOMContentLoaded", build, { once: true });
  }
})();
