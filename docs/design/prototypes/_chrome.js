// Prototype chrome (prototypes only): sidebar ≥ 1280 px, navigation rail
// 768–1279 px, top bar + tab bar < 768 px. Spec: 03-components.md § 19.
// Page sets <body data-nav="ask" data-as="marek"> ; ?as=jana overrides.
(function () {
  var q = new URLSearchParams(location.search);
  var body = document.body;
  var as = q.get("as") || body.dataset.as || "marek";
  body.dataset.as = as;
  body.dataset.role = as === "marek" || as === "tomas" ? "board" : "owner";
  body.dataset.state = q.get("state") || body.dataset.state || "default";
  var nav = body.dataset.nav;

  var people = {
    marek: { name: "Marek Hájek", initials: "MH", role: "předseda výboru", short: "Výbor" },
    tomas: { name: "Tomáš Beneš", initials: "TB", role: "člen výboru", short: "Výbor" },
    jana: { name: "Jana Vlčková", initials: "JV", role: "vlastnice · jednotka 12", short: "Jedn. 12" },
    petr: { name: "Petr Šimek", initials: "PŠ", role: "vlastník · jednotka 7", short: "Jedn. 7" },
  };
  var me = people[as];
  var board = body.dataset.role === "board";

  var items = [
    { id: "home", icon: "house", label: "Domů" },
    { id: "ask", icon: "message-square-text", label: "Zeptat se" },
    { id: "documents", icon: "files", label: "Dokumenty" },
    board ? { id: "review", icon: "list-checks", label: "Ke kontrole", count: "3" } : null,
    { id: "inbox", icon: "inbox", label: "Požadavky", count: board ? "4" : "1" },
    { id: "deadlines", icon: "calendar-clock", label: "Termíny", alert: board },
  ].filter(Boolean);
  var registers = [
    { id: "resolutions", icon: "gavel", label: "Usnesení" },
    board ? { id: "contracts", icon: "file-signature", label: "Smlouvy", lock: true } : null,
    { id: "inspections", icon: "clipboard-check", label: "Revize" },
  ].filter(Boolean);

  function navItem(it) {
    var cur = it.id === nav ? ' aria-current="page"' : "";
    var right = it.count
      ? '<span class="navcount">' + it.count + "</span>"
      : it.alert
      ? '<span class="ml-auto inline-flex items-center gap-1 text-caption font-medium text-danger-ink"><span class="size-1.5 rounded-full bg-danger"></span>1 po termínu</span>'
      : it.lock
      ? '<i data-lucide="lock-keyhole" class="ml-auto !size-3.5 text-ink-muted" aria-label="Jen výbor"></i>'
      : "";
    return '<a href="#" class="navitem"' + cur + '><i data-lucide="' + it.icon + '"></i><span>' + it.label + "</span>" + right + "</a>";
  }

  var sidebar =
    '<aside class="hidden xl:flex sticky top-0 h-dvh w-(--sidebar-width) shrink-0 flex-col border-r border-line bg-surface" aria-label="Hlavní navigace">' +
    '<div class="px-4 pt-4 pb-3">' +
    '<div class="font-serif text-lead font-semibold tracking-[-0.01em]">Paměť domu</div>' +
    '<button class="mt-3 -mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-2 rounded-control px-1.5 py-1.5 text-left hover:bg-hover">' +
    '<span class="min-w-0 flex-1"><span class="block truncate text-sm font-semibold">SVJ Dům U Tří lip</span><span class="block text-caption text-ink-muted">Brno · 48 jednotek</span></span>' +
    '<i data-lucide="chevrons-up-down" class="size-4 text-ink-muted"></i></button>' +
    '<button class="mt-2 flex h-9 w-full items-center gap-2 rounded-control border border-line bg-raised px-2.5 text-sm text-ink-muted hover:bg-hover">' +
    '<i data-lucide="search" class="size-4"></i><span class="flex-1 text-left">Hledat a příkazy</span><span class="kbd">⌘K</span></button>' +
    "</div>" +
    '<nav class="flex-1 overflow-y-auto px-2"><div class="space-y-0.5">' + items.map(navItem).join("") + "</div>" +
    '<div class="mt-5 mb-1 px-2.5 text-caption font-medium text-ink-muted">Rejstříky</div><div class="space-y-0.5">' + registers.map(navItem).join("") + "</div></nav>" +
    '<div class="border-t border-line px-2 py-2">' + navItem({ id: "settings", icon: "settings", label: "Nastavení" }) + "</div>" +
    '<div class="mx-3 mb-3 rounded-container border border-line bg-raised p-3">' +
    '<p class="text-caption font-semibold text-ink">Demo · fiktivní dům</p><p class="text-caption text-ink-muted">Soukromá kopie, smaže se za 23 h.</p>' +
    '<div class="mt-2.5 flex items-center gap-2.5"><span class="grid size-8 place-items-center rounded-full bg-subtle text-caption font-semibold text-ink">' + me.initials + "</span>" +
    '<span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">' + me.name + '</span><span class="block truncate text-caption text-ink-muted">' + me.role + "</span></span></div>" +
    '<button class="btn btn-secondary btn-sm mt-2.5 w-full"><i data-lucide="repeat-2"></i>Přepnout osobu</button></div>' +
    "</aside>";

  function railItem(it) {
    var cur = it.id === nav ? ' aria-current="page"' : "";
    var dot = it.count || it.alert ? '<span class="absolute right-3 top-1.5 size-2 rounded-full ' + (it.alert ? "bg-danger" : "bg-accent") + '"></span>' : "";
    return '<a href="#" class="relative flex flex-col items-center gap-1 rounded-control py-2 text-caption font-medium text-ink-muted hover:bg-hover aria-[current=page]:bg-accent-subtle aria-[current=page]:text-accent-ink"' + cur + '><i data-lucide="' + it.icon + '" class="size-5"></i>' + it.label.replace("Ke kontrole", "Kontrola") + dot + "</a>";
  }
  var rail =
    '<aside class="hidden md:flex xl:hidden sticky top-0 h-dvh w-(--rail-width) shrink-0 flex-col items-stretch gap-1 border-r border-line bg-surface px-2 py-3" aria-label="Hlavní navigace">' +
    '<div class="mb-2 text-center font-serif text-title font-semibold">P</div>' +
    items.map(railItem).join("") + railItem({ id: "registers", icon: "library", label: "Rejstříky" }) +
    '<div class="mt-auto">' + railItem({ id: "settings", icon: "settings", label: "Nastavení" }) + "</div></aside>";

  var tabs = [items[0], items[1], items[2], items.find(function (i) { return i.id === "inbox"; }), { id: "more", icon: "menu", label: "Více", count: board ? "3" : "" }];
  var tabbar =
    '<nav class="md:hidden fixed inset-x-0 bottom-0 z-(--z-nav) flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm" aria-label="Hlavní navigace">' +
    tabs.map(function (it) {
      var cur = it.id === nav ? ' aria-current="page"' : "";
      var badge = it.count ? '<span class="absolute -right-2 -top-1 grid min-w-4 h-4 place-items-center rounded-full bg-accent px-1 text-[0.6875rem] font-semibold leading-none text-on-accent">' + it.count + "</span>" : "";
      return '<a href="#" class="tabitem"' + cur + '><span class="relative"><i data-lucide="' + it.icon + '"></i>' + badge + "</span>" + it.label + "</a>";
    }).join("") +
    "</nav>";

  var topbar =
    '<div class="md:hidden">' +
    '<div class="flex h-7 items-center justify-center gap-1.5 bg-surface text-caption text-ink-muted border-b border-line"><span class="font-semibold text-ink">Demo</span>· fiktivní dům · smaže se za 23 h</div>' +
    '<header class="sticky top-0 z-(--z-sticky) flex h-(--topbar-height) items-center gap-2 border-b border-line bg-canvas/95 px-2 backdrop-blur-sm">' +
    '<button class="btn btn-ghost h-11 px-2 text-left"><span><span class="block text-sm font-semibold leading-tight">Dům U Tří lip</span><span class="block text-caption font-normal text-ink-muted leading-tight">' + me.role + '</span></span><i data-lucide="chevron-down" class="!size-4 text-ink-muted"></i></button>' +
    '<span class="flex-1"></span><span id="topbar-actions" class="flex items-center"></span>' +
    '<button class="grid size-11 place-items-center rounded-full" aria-label="Účet: ' + me.name + '"><span class="grid size-8 place-items-center rounded-full bg-subtle text-caption font-semibold">' + me.initials + "</span></button>" +
    "</header></div>";

  var shell = document.getElementById("shell");
  shell.insertAdjacentHTML("afterbegin", sidebar + rail);
  var main = document.getElementById("app");
  main.insertAdjacentHTML("afterbegin", topbar);
  body.insertAdjacentHTML("beforeend", tabbar);
  var extra = document.getElementById("topbar-extra");
  if (extra) document.getElementById("topbar-actions").appendChild(extra.content.cloneNode(true));

  window.addEventListener("DOMContentLoaded", function () {
    if (window.lucide) lucide.createIcons({ attrs: { "stroke-width": 1.75, "aria-hidden": "true" } });
  });
})();
