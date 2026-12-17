// M5 acceptance (US-13, US-14, US-15) on the real Worker with Claude off
// (the template draft cites the board's passages, no cost): the owner of
// unit 12 escalates a question the documents do not answer; the board sees
// it unread, opens it, drafts with AI, edits the draft, sends it; the
// owner sees the reply marked as an edited AI draft, and her unread state
// clears after the thread was in view. An owner writes a request of her
// own, and the board's announcement reaches her inbox. (That owners never
// see each other's requests is proven under RLS in tests/db and
// tests/integration.)
import { expect, test } from "@playwright/test";
import { boardWithOwner, upload } from "./building";
import { expectAccessible, watchConsole } from "./support";

const RULES = [
  "Cl. 9 Kola a kocarky",
  "Kola lze ulozit ve sklepe nebo v kolarne v prizemi, nikoli na chodbe.",
];

test("owner escalates, the board drafts, edits and sends, the owner reads the reply", async ({
  page,
  browser,
}) => {
  test.slow();
  const errors = watchConsole(page);
  const { buildingPath, owner, context } = await boardWithOwner(page, browser);
  await upload(page, `${buildingPath}/documents`, "Domovni rad 2023", "Všichni vlastníci", RULES);
  await page.getByRole("button", { name: "Zveřejnit" }).click();
  await expect(page.getByText(/Dokument zveřejněn/)).toBeVisible();

  // The owner asks something the documents do not cover and escalates it.
  await owner.goto(`${buildingPath}/ask`);
  await owner.getByRole("textbox", { name: "Otázka" }).fill("Kdy se bude malovat schodiště?");
  await owner.getByRole("button", { name: "Odeslat otázku" }).click();
  await expect(owner.getByText("Vaše dokumenty tohle neřeší.")).toBeVisible({ timeout: 30_000 });
  await owner.getByRole("button", { name: "Zeptat se výboru" }).click();
  const sheet = owner.getByRole("dialog", { name: "Zeptat se výboru" });
  await sheet
    .getByRole("textbox", { name: "Zpráva" })
    .fill("Kdy se bude malovat schodiště? A kde lze ulozit kola?");
  await sheet.getByRole("button", { name: "Odeslat výboru" }).click();
  await expect(owner.getByRole("link", { name: "Zobrazit požadavek" })).toBeVisible();

  // The board: one unread request in the navigation and the list.
  await page.goto(`${buildingPath}/inbox`);
  await expect(page.getByRole("heading", { level: 1, name: "Požadavky" })).toBeVisible();
  await expect(page.getByText("1 nepř.")).toBeVisible();
  const row = page.getByRole("link", { name: /Kdy se bude malovat schodiště/ });
  await expect(row).toContainText("Nepřečteno");
  await expect(row).toContainText("z otázky v Paměti domu");
  await expectAccessible(page);
  await row.click();

  // The thread shows the question it came from, never the conversation.
  await expect(page.getByText("Z otázky v Paměti domu:")).toBeVisible();
  await expect(
    page.getByText("Konverzace zůstává soukromá; vidíte jen tuto otázku."),
  ).toBeVisible();

  // Draft with AI (the template while Claude is off), then edit and send.
  await page.getByRole("button", { name: "Navrhnout odpověď s AI" }).click();
  const reply = page.getByRole("textbox", { name: "Text odpovědi" });
  await expect(reply).toHaveValue(/Dobrý den,/, { timeout: 30_000 });
  await expect(page.getByText(/Návrh AI · cituje 1 zdroj · upravte a odešlete/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Zdroje návrhu" })).toBeVisible();
  await expectAccessible(page);

  // Unedited: the send asks first; [Upravit] returns to the text.
  await page.getByRole("button", { name: /^Odeslat( odpověď)?$/ }).click();
  await expect(page.getByText("Odeslat návrh beze změn?")).toBeVisible();
  await page.getByRole("button", { name: "Upravit" }).click();
  // the question fades out (150 ms) before its own Odeslat is gone
  await expect(page.getByText("Odeslat návrh beze změn?")).toBeHidden();
  await reply.fill(`${await reply.inputValue()}\nMalovat se bude na jaře.`);
  await expect(page.getByText(/Upraveno vámi/)).toBeVisible();
  await page.getByRole("button", { name: /^Odeslat( odpověď)?$/ }).click();
  await expect(page.getByText("Odpověď odeslána – Jana Vlčková, jednotka 12.")).toBeVisible();
  await expect(page.getByText("Návrh AI upravený výborem")).toBeVisible();

  // The owner: an unread reply, then read after the thread was in view.
  await owner.goto(`${buildingPath}/inbox`);
  const mine = owner.getByRole("link", { name: /Kdy se bude malovat schodiště/ });
  await expect(mine).toContainText("Nepřečteno");
  await expect(mine).toContainText("Zodpovězený");
  await mine.click();
  await expect(owner.getByText(/Malovat se bude na jaře/)).toBeVisible();
  await expect(owner.getByText("Návrh AI upravený výborem")).toBeVisible();
  await expect(owner.getByText("výbor SVJ").first()).toBeVisible();
  await expectAccessible(owner);
  await owner.waitForTimeout(2_500);
  await owner.goto(`${buildingPath}/inbox`);
  await expect(
    owner.getByRole("link", { name: /Kdy se bude malovat schodiště/ }),
  ).not.toContainText("Nepřečteno");

  expect(errors).toEqual([]);
  await context.close();
});

test("an owner writes a new request; the board publishes an announcement", async ({
  page,
  browser,
}) => {
  test.slow();
  const { buildingPath, owner, context } = await boardWithOwner(page, browser);

  await owner.goto(`${buildingPath}/inbox`);
  await expect(owner.getByText("Zatím jste výboru nepsali.")).toBeVisible();
  await owner.getByRole("button", { name: "Nový požadavek" }).first().click();
  const dialog = owner.getByRole("dialog", { name: "Nový požadavek výboru" });
  await dialog.getByRole("button", { name: "Odeslat výboru" }).click();
  await expect(dialog.getByText("Napište předmět (3 až 140 znaků).")).toBeVisible();
  await dialog.getByRole("textbox", { name: "Předmět" }).fill("Kape kohoutek ve sklepě");
  await dialog.getByRole("radio", { name: "Oprava" }).check();
  await dialog.getByRole("textbox", { name: "Zpráva" }).fill("Kohoutek u kolárny kape.");
  await dialog.getByRole("button", { name: "Odeslat výboru" }).click();
  await expect(owner).toHaveURL(/\/inbox\/[0-9a-f-]{36}/);

  // Board: filter by category, then publish an announcement.
  await page.goto(`${buildingPath}/inbox?status=all&category=repair`);
  await expect(page.getByRole("link", { name: /Kape kohoutek ve sklepě/ })).toBeVisible();
  await page.goto(`${buildingPath}/inbox?status=all&category=complaint`);
  await expect(page.getByText("Pro kategorii Stížnost nic nemáme.")).toBeVisible();
  await page.getByRole("button", { name: "Nové oznámení" }).click();
  const form = page.getByRole("dialog", { name: "Nové oznámení" });
  await form.getByRole("textbox", { name: "Nadpis" }).fill("Odečty vodoměrů");
  await form.getByRole("textbox", { name: "Text oznámení" }).fill("Ve čtvrtek od 8 do 12 h.");
  await form.getByRole("button", { name: "Náhled" }).click();
  await form.getByRole("button", { name: /Zveřejnit pro/ }).click();
  await expect(page.getByText("Oznámení zveřejněno.")).toBeVisible();

  // US-15: owners see it in their inbox (the home of a building without
  // published documents shows the owner's first-run state, 04-screens § 3).
  await owner.goto(`${buildingPath}/inbox/announcements`);
  await expect(owner.getByText("Odečty vodoměrů")).toBeVisible();
  await context.close();
});
