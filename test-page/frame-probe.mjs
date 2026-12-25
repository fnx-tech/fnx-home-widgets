// The script the test page adds inside the sealed frame, ahead of the homepage's own scripts, to see what the widget contacts and downloads.
// resources holds the size the browser reports for each download; a download that reports 0 bytes in every field (a cross-origin answer without Timing-Allow-Origin) goes to sizeUnknown.
// failedRequests holds the fetch and XHR addresses that failed; the checker keeps those that were declared.
// webrtcUsed is true once the frame loader logs its `fnx-webrtc:` mark on console.debug, which it does when the widget touches a WebRTC constructor; the probe must wrap console.debug before the loader binds it.
// It runs under the frame's nonce and reports to the test page with one message; the homepage's page never contains it.
import { escapeForInlineScript } from './frame-document.mjs';

export const REPORT_TYPE = 'fnx:report';

const probe = `(function () {
  var contacted = [], loadErrors = [], downloads = [], resources = [], sizeUnknown = [], failedRequests = [], webrtcUsed = false, queued = false;
  var isWeb = function (address) { return /^(https?|wss?):/i.test(address); };
  var add = function (list, value) { if (list.indexOf(value) < 0) list.push(value); };
  var send = function () {
    queued = false;
    parent.postMessage({ type: '${REPORT_TYPE}', contacted: contacted.slice(), loadErrors: loadErrors.slice(), downloads: downloads.slice(), resources: resources.slice(), sizeUnknown: sizeUnknown.slice(), failedRequests: failedRequests.slice(), webrtcUsed: webrtcUsed }, '*');
  };
  var changed = function () { if (!queued) { queued = true; setTimeout(send, 0); } };
  var absolute = function (value) {
    try { return new URL(value && value.url ? value.url : String(value), document.baseURI).href; } catch (error) { return String(value); }
  };
  var contact = function (address) { if (isWeb(address)) { add(contacted, address); changed(); } };
  var fail = function (text) { add(loadErrors, text); changed(); };
  var refused = function (address) { add(failedRequests, address); changed(); };
  var measure = function (entry) {
    if (!isWeb(entry.name)) return;
    var bytes = entry.encodedBodySize || entry.transferSize || 0;
    if (bytes > 0) resources.push({ address: entry.name, bytes: bytes });
    else if (!entry.decodedBodySize) add(sizeUnknown, entry.name);
    else resources.push({ address: entry.name, bytes: entry.decodedBodySize });
    changed();
  };
  var keep = function (address, buffer) { downloads.push({ address: address, bytes: new Uint8Array(buffer) }); changed(); };

  addEventListener('securitypolicyviolation', function (event) { contact(event.blockedURI); });
  addEventListener('error', function (event) {
    var target = event.target;
    var address = target && target !== window ? target.src || target.href : '';
    if (address) { contact(address); fail('Could not load ' + address); }
    else fail(String(event.message));
  }, true);
  addEventListener('unhandledrejection', function (event) {
    var reason = event.reason;
    fail(String(reason && reason.message ? reason.message : reason));
  });

  if (window.PerformanceObserver) {
    try {
      new PerformanceObserver(function (list) { list.getEntries().forEach(function (entry) { contact(entry.name); measure(entry); }); }).observe({ type: 'resource', buffered: true });
    } catch (error) { /* a browser without resource timing leaves the other hooks in charge */ }
  }

  var nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function (input) {
      var address = absolute(input);
      contact(address);
      return nativeFetch.apply(this, arguments).then(
        function (response) {
          response.clone().arrayBuffer().then(function (buffer) { keep(address, buffer); }, function () {});
          return response;
        },
        function (error) { refused(address); throw error; }
      );
    };
  }

  var nativeOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, address) {
    var full = absolute(address);
    contact(full);
    this.addEventListener('error', function () { refused(full); });
    this.addEventListener('load', function () {
      var body = this.response;
      if (body instanceof ArrayBuffer) keep(full, body);
      else if (typeof body === 'string') keep(full, new TextEncoder().encode(body).buffer);
    });
    return nativeOpen.apply(this, arguments);
  };

  if (navigator.sendBeacon) {
    var nativeBeacon = navigator.sendBeacon;
    navigator.sendBeacon = function (address) { contact(absolute(address)); return nativeBeacon.apply(this, arguments); };
  }

  var nativeDebug = console.debug;
  console.debug = function (text) {
    if (typeof text === 'string' && text.indexOf('fnx-webrtc:') === 0) { webrtcUsed = true; changed(); }
    return nativeDebug.apply(this, arguments);
  };

  changed();
})();`;

/** The probe as the text of an inline script, safe to place in the page. */
export const frameProbe = escapeForInlineScript(probe);
