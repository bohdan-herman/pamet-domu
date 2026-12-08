// Prototype loader (prototypes only — not app code).
// Inlines the real src/styles/tokens.css and the prototype component layer
// (proto.css) into a <style type="text/tailwindcss">, then loads the Tailwind 4
// browser build from a CDN. Serve the repo root over HTTP (port 4302):
//   python3 -m http.server 4302 --bind 127.0.0.1
//   open http://127.0.0.1:4302/docs/design/prototypes/ask.html
(function () {
  function get(url) {
    var x = new XMLHttpRequest();
    x.open("GET", url, false); // synchronous on purpose: tokens must exist before Tailwind runs
    x.send();
    if (x.status !== 200) throw new Error("Cannot load " + url);
    return x.responseText;
  }
  var css = "@import \"tailwindcss\";\n" + get("/src/styles/tokens.css") + "\n" + get("/docs/design/prototypes/proto.css");
  document.write('<style type="text/tailwindcss">' + css + "</style>");
  document.write('<script src="https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4.1.18"><\/script>');
  var theme = new URLSearchParams(location.search).get("theme");
  if (theme) document.documentElement.setAttribute("data-theme", theme);
})();
