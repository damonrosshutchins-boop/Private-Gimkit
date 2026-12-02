/*
 * Manual JavaScript injector for the private Gimkit proxy.
 *
 * Nothing here runs automatically. The button only opens a panel; code runs
 * only when the user presses Run. The first use requires an explicit warning
 * acknowledgement. The UI lives in a shadow root so Gimkit's CSS cannot break
 * it, and no pasted code is stored anywhere.
 */
(function () {
  "use strict";

  if (window.__privateGimkitInjectorLoaded) return;
  window.__privateGimkitInjectorLoaded = true;

  var ACK_KEY = "private-gimkit-injector-ack-v1";
  var host;
  var root;
  var panel;
  var backdrop;
  var textarea;
  var status;
  var runButton;
  var activeRun = 0;

  function acknowledged() {
    try {
      return localStorage.getItem(ACK_KEY) === "yes";
    } catch (_) {
      return false;
    }
  }

  function rememberAcknowledgement() {
    try {
      localStorage.setItem(ACK_KEY, "yes");
    } catch (_) {
      // Private browsing can block storage. The warning will show again.
    }
  }

  function setStatus(text, isError) {
    if (!status) return;
    status.textContent = text;
    status.style.color = isError ? "#ff9aa6" : "#aab4d4";
  }

  function openPanel() {
    if (!acknowledged()) {
      showDisclaimer();
      return;
    }
    hideDisclaimer();
    panel.hidden = false;
    textarea.focus();
  }

  function closePanel() {
    activeRun += 1;
    runButton.disabled = false;
    panel.hidden = true;
    setStatus("", false);
  }

  function showDisclaimer() {
    backdrop.hidden = false;
    var accept = backdrop.querySelector("[data-accept]");
    if (accept) accept.focus();
  }

  function hideDisclaimer() {
    backdrop.hidden = true;
  }

  function describe(value) {
    if (value === undefined) return "Code ran.";
    try {
      var text = String(value);
      if (text.length > 180) text = text.slice(0, 180) + "...";
      return "Code ran. Returned: " + text;
    } catch (_) {
      return "Code ran.";
    }
  }

  function errorText(error, prefix) {
    var message =
      error && error.message ? String(error.message) : "The code could not run.";
    if (/unsafe-eval|content security policy/i.test(message)) {
      message = "This page blocks eval through its Content Security Policy.";
    }
    return prefix + message;
  }

  function evaluateModule(code) {
    if (
      typeof Blob !== "function" ||
      typeof URL === "undefined" ||
      !URL.createObjectURL
    ) {
      throw new Error("ES modules are not supported in this browser.");
    }

    var blob = new Blob([code], { type: "text/javascript" });
    var url = URL.createObjectURL(blob);
    return import(url).then(
      function () {
        return undefined;
      },
      function (error) {
        throw error;
      }
    ).finally(function () {
      URL.revokeObjectURL(url);
    });
  }

  function evaluateAsyncScript(code) {
    var source = "(async function(){\n" + code + "\n})()";
    try {
      new Function(source);
    } catch (error) {
      if (!error || error.name !== "SyntaxError") throw error;
      // Static import/export and import.meta are module-only syntax.
      return evaluateModule(code);
    }
    return (0, eval)(source);
  }

  var PARSE_ONLY = "__private_gimkit_parse_only__";

  function parseScript(code) {
    try {
      // Parse with eval, but throw before any user statement can run. If the
      // script parses, the first statement throws our sentinel; if it does
      // not parse, eval throws a SyntaxError without executing user code.
      // This correctly rejects top-level return, await, and module syntax.
      (0, eval)('throw "' + PARSE_ONLY + '";\n' + code);
      return null;
    } catch (error) {
      if (error === PARSE_ONLY) return null;
      if (error && error.name === "SyntaxError") return error;
      throw error;
    }
  }

  function evaluate(code) {
    var parseError = parseScript(code);
    if (!parseError) return (0, eval)(code);

    // Scripts cannot use top-level await, return, or module syntax. Retry
    // those snippets in a wrapper so common console-style code still works.
    return evaluateAsyncScript(code);
  }

  function run() {
    var code = textarea.value;
    if (!code.trim()) {
      setStatus("Paste some JavaScript first.", true);
      return;
    }

    var runId = (activeRun += 1);
    var isCurrent = function () {
      return runId === activeRun;
    };

    setStatus("Running...", false);
    runButton.disabled = true;
    var pending = false;

    try {
      var result = evaluate(code);
      if (result && typeof result.then === "function") {
        pending = true;
        setStatus("Code started; waiting for its promise...", false);
        var settled = false;
        var timer = setTimeout(function () {
          if (settled || !isCurrent()) return;
          runButton.disabled = false;
          setStatus("The code is still running. Run is available again.", false);
        }, 15000);
        Promise.resolve(result).then(
          function (value) {
            if (!isCurrent()) return;
            settled = true;
            clearTimeout(timer);
            setStatus(describe(value), false);
          },
          function (error) {
            if (!isCurrent()) return;
            settled = true;
            clearTimeout(timer);
            setStatus(errorText(error, "Async error: "), true);
          }
        ).finally(function () {
          if (isCurrent()) runButton.disabled = false;
        });
      } else {
        setStatus(describe(result), false);
      }
    } catch (error) {
      setStatus(errorText(error, "Error: "), true);
    } finally {
      if (!pending) runButton.disabled = false;
    }
  }

  function build() {
    host = document.createElement("div");
    host.id = "private-gimkit-injector-host";
    host.setAttribute("data-private-gimkit-injector", "");
    root = host.attachShadow({ mode: "open" });
    root.innerHTML =
      "<style>" +
      ":host{all:initial}" +
      "*,*::before,*::after{box-sizing:border-box}" +
      ".host-layer{position:fixed;inset:0;z-index:2147483647;pointer-events:none;" +
      "font:14px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}" +
      ".inject-button{position:fixed;top:14px;right:14px;pointer-events:auto;display:flex;" +
      "align-items:center;gap:7px;padding:9px 13px;border:1px solid #3b4260;border-radius:999px;" +
      "background:#111525;color:#e9edff;box-shadow:0 8px 24px rgba(0,0,0,.35);" +
      "font-family:inherit;font-size:12px;font-weight:700;line-height:1.1;letter-spacing:.02em;cursor:pointer}" +
      ".inject-button:hover{background:#1a2035;border-color:#6c5ce7}" +
      ".inject-button:focus-visible,.dialog button:focus-visible,textarea:focus-visible{" +
      "outline:2px solid #a99dff;outline-offset:2px}" +
      ".inject-button svg{width:14px;height:14px}" +
      ".panel{position:fixed;top:58px;right:14px;pointer-events:auto;width:min(390px,calc(100vw - 28px));" +
      "border:1px solid #303752;border-radius:16px;background:#151927;color:#f5f7ff;" +
      "box-shadow:0 24px 70px rgba(0,0,0,.55);padding:16px}" +
      ".panel[hidden],.backdrop[hidden]{display:none!important}" +
      ".panel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}" +
      ".panel-title{margin:0;font-family:inherit;font-size:15px;font-weight:800;line-height:1.3;letter-spacing:-.01em}" +
      ".close{pointer-events:auto;width:28px;height:28px;border:1px solid #353d5a;border-radius:8px;" +
      "background:#101424;color:#c8d0ea;font-family:inherit;font-size:17px;font-weight:700;line-height:1;cursor:pointer}" +
      ".close:hover{background:#202741}" +
      ".tip{margin:0 0 10px;color:#9aa4c2;font-size:11.5px;line-height:1.5}" +
      "textarea{display:block;width:100%;height:170px;min-height:110px;resize:vertical;padding:11px;" +
      "border:1px solid #353d5a;border-radius:10px;background:#0d1120;color:#e8ecff;" +
      "font:12px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}" +
      ".actions{display:flex;gap:8px;margin-top:10px}" +
      ".actions button{flex:1;pointer-events:auto;padding:9px 12px;border-radius:9px;cursor:pointer;" +
      "font-family:inherit;font-size:12px;font-weight:700;line-height:1.2}" +
      ".run{border:0;background:#8b7cff;color:#0c0b16}" +
      ".run:hover{background:#a99dff}.run:disabled{opacity:.6;cursor:wait}" +
      ".clear{border:1px solid #3b4260;background:#101424;color:#d7ddf0}" +
      ".clear:hover{background:#202741}" +
      ".status{min-height:17px;margin:9px 0 0;color:#aab4d4;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.45;" +
      "white-space:pre-wrap;overflow-wrap:anywhere}" +
      ".backdrop{position:fixed;inset:0;z-index:2147483647;pointer-events:auto;display:grid;place-items:center;" +
      "padding:18px;background:rgba(4,6,12,.72);backdrop-filter:blur(4px)}" +
      ".dialog{width:min(440px,100%);border:1px solid #3b4260;border-radius:16px;background:#151927;" +
      "color:#f5f7ff;box-shadow:0 30px 90px rgba(0,0,0,.6);padding:20px;font-family:inherit;font-size:14px;line-height:1.55}" +
      ".dialog h2{margin:0 0 8px;font-family:inherit;font-size:17px;font-weight:800;line-height:1.3;letter-spacing:-.02em}" +
      ".dialog p{margin:0 0 11px;color:#c4cce4}" +
      ".danger{border:1px solid rgba(255,154,166,.32);border-radius:10px;background:rgba(255,154,166,.08);" +
      "padding:10px 12px;color:#f2bec5;font-size:12px;line-height:1.55}" +
      ".dialog-actions{display:flex;gap:8px;margin-top:15px}" +
      ".dialog-actions button{flex:1;pointer-events:auto;padding:10px 12px;border-radius:9px;" +
      "cursor:pointer;font-family:inherit;font-size:12px;font-weight:700;line-height:1.2}" +
      ".accept{border:0;background:#ff9aa6;color:#2b0b10}" +
      ".cancel{border:1px solid #3b4260;background:#101424;color:#d7ddf0}" +
      ".sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;" +
      "clip:rect(0,0,0,0);white-space:nowrap;border:0}" +
      "</style>" +
      '<div class="host-layer">' +
      '<button class="inject-button" type="button" data-open aria-label="Open JavaScript injector">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="m8 9-4 3 4 3"/><path d="m16 9 4 3-4 3"/><path d="m13 5-2 14"/>' +
      "</svg><span>Inject JS</span></button>" +
      '<section class="panel" data-panel hidden aria-label="JavaScript injector">' +
      '<div class="panel-head"><h2 class="panel-title">Inject JavaScript</h2>' +
      '<button class="close" type="button" data-close aria-label="Close injector">&times;</button></div>' +
      '<p class="tip">Paste code below, then press Run. Supports scripts and ES modules; return values appear here; console output stays in DevTools. Only run code you wrote or fully trust.</p>' +
      '<label class="sr" for="private-gimkit-code">JavaScript code</label>' +
      '<textarea id="private-gimkit-code" data-code spellcheck="false" ' +
      'placeholder="// Paste JavaScript here"></textarea>' +
      '<div class="actions"><button class="run" type="button" data-run>Run</button>' +
      '<button class="clear" type="button" data-clear>Clear</button></div>' +
      '<p class="status" data-status role="status" aria-live="polite"></p>' +
      "</section>" +
      '<div class="backdrop" data-backdrop hidden>' +
      '<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="private-gimkit-warning-title">' +
      '<h2 id="private-gimkit-warning-title">Before you inject code</h2>' +
      '<p>This panel runs whatever JavaScript you paste inside the proxied Gimkit page. It is not sandboxed.</p>' +
      '<div class="danger"><strong>Only use code you trust.</strong> Code from a stranger, a video, or a chat message ' +
      "can read or change this page, access your Gimkit session, or violate Gimkit's rules and get your account banned. " +
      "There is no undo.</div>" +
      '<div class="dialog-actions"><button class="accept" type="button" data-accept>I understand</button>' +
      '<button class="cancel" type="button" data-cancel>Cancel</button></div>' +
      "</div></div>" +
      "</div>";

    document.documentElement.appendChild(host);

    panel = root.querySelector("[data-panel]");
    backdrop = root.querySelector("[data-backdrop]");
    textarea = root.querySelector("[data-code]");
    status = root.querySelector("[data-status]");
    runButton = root.querySelector("[data-run]");

    root.querySelector("[data-open]").addEventListener("click", openPanel);
    root.querySelector("[data-close]").addEventListener("click", closePanel);
    root.querySelector("[data-accept]").addEventListener("click", function () {
      rememberAcknowledgement();
      hideDisclaimer();
      panel.hidden = false;
      textarea.focus();
    });
    root.querySelector("[data-cancel]").addEventListener("click", hideDisclaimer);
    root.querySelector("[data-clear]").addEventListener("click", function () {
      activeRun += 1;
      runButton.disabled = false;
      textarea.value = "";
      setStatus("", false);
      textarea.focus();
    });
    runButton.addEventListener("click", run);

    textarea.addEventListener("keydown", function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        run();
      }
    });

    function onKeydown(event) {
      if (event.key !== "Escape") return;
      if (!backdrop.hidden) {
        hideDisclaimer();
      } else if (!panel.hidden) {
        closePanel();
      }
    }
    root.addEventListener("keydown", onKeydown);

    // Keep the injector's clicks and typing out of Gimkit's own handlers.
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
