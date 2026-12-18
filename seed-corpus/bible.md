# Building bible — SVJ Dům U Tří lip (seed corpus v1)

> Ground truth for the synthetic seed corpus and the evaluation set.
> Everything here is **fictional**: the building, the association, every person,
> company, address, IČO and invoice number. No real SVJ, minutes or private
> model bylaws were copied. Czech terms are kept where they are what the
> documents say. Amounts are in CZK; dates are ISO (`YYYY-MM-DD`).
> "Today" in the demo is 2026-12-08.
>
> The ten documents of corpus v1 are listed in § 12 with their manifest keys.
> When a fact below is marked *(outside corpus v1)* it is background that no
> v1 document states; evaluation questions must not rely on it.

## 1. The association and the building

| Fact | Value |
|---|---|
| Name | Společenství vlastníků Dům U Tří lip (short: SVJ Dům U Tří lip) |
| Seat | U Tří lip 1480/14, 612 00 Brno |
| IČO | 75091437 (fictional; passes the mod-11 checksum, not checked against ARES) |
| Founded | 2005 (ustavující shromáždění 2005-04-12 *(outside corpus v1)*); original 2005 bylaws from the official model NV 371/2004 Sb. (separate "official model" document, not in v1) |
| Building | one building, two entrances: **vchod A** = U Tří lip 1480/14, units 1–24; **vchod B** = U Tří lip 1481/16, units 25–48 |
| Floors | 1. PP (cellars, klubovna in vchod A, gas pipes) + 1.–5. NP; flat roof over 5. NP |
| Units | 48 flats; each entrance: 1. NP units ×4, 2.–5. NP units ×5 per floor |
| Total floor area | 2 719.4 m² |
| Shares | integer, denominator **10 000** = votes; share ∝ floor area (bylaws art. 11.1); sum = 10 000 |
| Common rooms | kolárna (1. NP vchod A), kočárkárna (1. NP vchod B), waste bins at vchod B |
| Lifts | 2 (one per entrance), 500 kg / 6 persons, 6 stops (1. PP – 5. NP), modernised 2009; serial numbers VM-2009-0417 (A), VM-2009-0418 (B) |
| Gas | NTL natural gas (2.1 kPa); HUP in a facade box at each entrance; steel risers in shafts; gas used in flats (cookers) |
| Facade | ETICS insulation 2019; woodpecker damage on north gable of vchod B repaired 2021 |
| Meeting place | zasedací místnost Základní školy Lipová (fictional) |

## 2. Units and shares

Floor-plan template per entrance — 1. NP: 36.9 (1+kk), 47.5 (2+kk), 52.3 (2+1),
29.8 (1+kk); 2.–5. NP: 74.6 (3+1), 52.3 (2+1), 68.4 (3+1), 41.8 (1+1),
61.2 (2+1). Shares are floor area / 2 719.4 × 10 000, rounded by the
largest-remainder method so they sum to exactly 10 000 (units 41 and 46 got
251, all other 68.4 m² flats 252). Monthly fond oprav per unit = area × rate.
Unit 12 sits directly above unit 7 (same position, vchod A, 3. NP vs 2. NP).

| Unit | Entrance | Floor | Layout | Floor area m² | Share /10000 | Fond oprav 22.00 | 25.00 | 28.50 | Owner (bible) |
|---:|:-:|:-:|:-:|---:|---:|---:|---:|---:|---|
| 1 | A | 1. NP | 1+kk | 36.9 | 136 | 811.80 | 922.50 | 1051.65 |  |
| 2 | A | 1. NP | 2+kk | 47.5 | 175 | 1045.00 | 1187.50 | 1353.75 |  |
| 3 | A | 1. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 | Alena Musilová |
| 4 | A | 1. NP | 1+kk | 29.8 | 110 | 655.60 | 745.00 | 849.30 |  |
| 5 | A | 2. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 6 | A | 2. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 7 | A | 2. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 | Petr Šimek |
| 8 | A | 2. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 9 | A | 2. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 | Radek Polách |
| 10 | A | 3. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 11 | A | 3. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 12 | A | 3. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 | Jana Vlčková |
| 13 | A | 3. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 14 | A | 3. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |
| 15 | A | 4. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 16 | A | 4. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 17 | A | 4. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 |  |
| 18 | A | 4. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 | Ondřej Malý |
| 19 | A | 4. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |
| 20 | A | 5. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 21 | A | 5. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 | Marek Hájek |
| 22 | A | 5. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 |  |
| 23 | A | 5. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 24 | A | 5. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |
| 25 | B | 1. NP | 1+kk | 36.9 | 136 | 811.80 | 922.50 | 1051.65 |  |
| 26 | B | 1. NP | 2+kk | 47.5 | 175 | 1045.00 | 1187.50 | 1353.75 | Jiřina Bartáková |
| 27 | B | 1. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 | Kateřina Holubová |
| 28 | B | 1. NP | 1+kk | 29.8 | 110 | 655.60 | 745.00 | 849.30 |  |
| 29 | B | 2. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 | Lucie Navrátilová |
| 30 | B | 2. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 31 | B | 2. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 | Stanislav Vrba |
| 32 | B | 2. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 33 | B | 2. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 | Ing. Helena Krejčí (not named in corpus v1) |
| 34 | B | 3. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 35 | B | 3. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 36 | B | 3. NP | 3+1 | 68.4 | 252 | 1504.80 | 1710.00 | 1949.40 | Václav Pokorný (not named in corpus v1) |
| 37 | B | 3. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 38 | B | 3. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |
| 39 | B | 4. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 |  |
| 40 | B | 4. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 | Tomáš Beneš |
| 41 | B | 4. NP | 3+1 | 68.4 | 251 | 1504.80 | 1710.00 | 1949.40 | — (spoke against art. 14.4 in 2021) |
| 42 | B | 4. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 43 | B | 4. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |
| 44 | B | 5. NP | 3+1 | 74.6 | 274 | 1641.20 | 1865.00 | 2126.10 | Libor Staněk |
| 45 | B | 5. NP | 2+1 | 52.3 | 192 | 1150.60 | 1307.50 | 1490.55 |  |
| 46 | B | 5. NP | 3+1 | 68.4 | 251 | 1504.80 | 1710.00 | 1949.40 |  |
| 47 | B | 5. NP | 1+1 | 41.8 | 154 | 919.60 | 1045.00 | 1191.30 |  |
| 48 | B | 5. NP | 2+1 | 61.2 | 225 | 1346.40 | 1530.00 | 1744.20 |  |

Units for the demo personas: **unit 12** — Jana Vlčková, vchod A, 3. NP,
3+1, 68.4 m², share 252/10 000, courtyard side; **unit 7** — Petr Šimek,
vchod A, 2. NP, 3+1, 68.4 m², share 252/10 000.

## 3. People and the board (výbor)

The board has 3 members, 5-year term (bylaws art. 3.2, 7.1); the board elects
its chair (art. 7.2); two members sign, one of them the chair (art. 7.3).

| Period | Members | Source |
|---|---|---|
| 2005-04-12 – 2010 | Zdeněk Kratochvíl (předseda), Alena Musilová, Jiří Kopecký | *(outside corpus v1)* |
| 2010 – 2015-06-18 | Zdeněk Kratochvíl (předseda), Alena Musilová, Václav Pokorný | *(outside corpus v1)* |
| 2015-06-18 – 2020-06-25 | **Alena Musilová (předsedkyně)**, **Marek Hájek (místopředseda)**, Václav Pokorný | signatures of the 2015 bylaws |
| 2020-06-25 – 2025-06-25 | **Marek Hájek (předseda)**, **Tomáš Beneš (člen, pokladník)**, Alena Musilová | 2021 minutes, 2021 amendment, 2023 house rules, 2024 contract, 2025 minutes bod 8 |
| 2025-06-26 – 2030-06-25 | **Marek Hájek (předseda)**, **Tomáš Beneš (místopředseda, pokladník)**, **Lucie Navrátilová (členka)** | 2025 minutes usnesení č. 6; chair/deputy roles shown in the 2026 accounts, letter and board minutes |

Board members' units: Hájek 21, Beneš 40, Navrátilová 29, Musilová 3,
Pokorný 36. Musilová served 2005–2025 ("dvacet let", 2025 minutes bod 8).

Other people: Ing. Pavel Doležal (gas revision technician, osvědčení
č. 4417/7/22/PZ-R-E2); Jaroslav Hrubý (plumber, 2026 leak); Ing. Radim Kolář
(jednatel, Výtahy Morava s.r.o.). Unit owners named in the corpus: see § 2.

## 4. Bylaws (stanovy) — key provisions

`2015-stanovy` — adopted by the assembly **2015-06-18**, effective the same
day, replaces the 2005 bylaws. Adoption votes are not stated in corpus v1.
Articles Čl. 1–16:

| Art. | Rule |
|---|---|
| 1.3 | two entrances; 48 flats, units 1–24 (A) and 25–48 (B) |
| 3.1 | organs: shromáždění, výbor; no kontrolní komise |
| 3.2 | board term 5 years |
| 4.2 | assembly powers incl. bylaws, house rules, board election, accounts, contributions, works/contracts above the art. 8.3 limit |
| 5.1 | annual assembly by 30 June; extraordinary on request of owners with ≥ 1/4 of votes |
| 5.2 | invitation ≥ 15 days ahead, posted in both entrances |
| 6.1 | quorum: present owners with **more than half of all votes**; votes = shares (10 000 total) |
| 6.2 | resolution: **majority of votes present** |
| 6.3 | change of bylaws: **≥ 3/4 of votes present** |
| 6.5 | per rollam: 15-day window, majority of all votes |
| 6.6 | minutes signed by chair + recorder, verified by two ověřovatelé, available within 30 days |
| 7.1–7.4 | board of 3, chair elected by the board, two signatures, quorum majority of members, meeting at least every 3 months |
| 8.3 | **board spending limit 200 000 Kč incl. VAT per case**, and for contracts whose total value over their term ≤ 200 000 Kč; emergencies may exceed it, assembly informed |
| 11.1 | shares ∝ floor area of flats (2 719.4 m²) |
| 11.2 | common parts incl. facade + insulation, roof, lifts, balconies and loggias |
| 11.3 | **risers (water, sewage, gas, heating) incl. the shut-off valve on each branch are common parts; pipes after that valve belong to the unit; the owner pays their repair** |
| 12.1 | contributions: fond oprav per m²/month + správa per unit/month, set by the assembly |
| 12.3 | due by the 20th of each month |
| 12.4 | service settlement by 30 April; balance due by 31 July |
| 12.5 | written reminder; court enforcement possible after > 3 months' arrears |
| 13.1 | accounting year = calendar year; accounts approved by the next assembly |
| 14.1–14.2 | use per purpose; works touching common parts need the board's prior written consent |

`2021-zmena-stanov` — amendment adopted **2021-06-14** by usnesení č. 5 of
the extraordinary assembly, effective 2021-06-14; inserts into art. 14:

- **14.3** — the owner must **notify the board in writing in advance** of
  installing an outdoor AC unit on the facade or a balcony; the notice gives
  the location and who will install it; conditions are set by assembly
  resolutions and the house rules.
- **14.4** — short-term accommodation (< 30 consecutive days): prior written
  notice to the board, a contact person reachable during the stay, guests must
  know the house rules, monthly report of the number of persons by the 10th;
  the owner is liable for guests' breaches.

## 5. House rules (domovní řád)

- Domovní řád **2016-04-26** *(outside corpus v1; corpus v2)*: art. 9.2 banned
  any technical equipment on the facade and balconies. Disapplied for AC units
  on balconies/loggias by usnesení č. 4 of 2021-06-14; replaced entirely by
  the 2023 rules.
- `2023-domovni-rad` — adopted by usnesení č. 6 of the annual assembly
  **2023-05-24** (votes not in corpus v1), effective **2023-07-01**.

| Art. | Rule |
|---|---|
| 2.1–2.2 | corridors kept clear; entrance doors locked 22:00–6:00 |
| 3.1 | **quiet hours 22:00–6:00** |
| 3.2 | noisy work Mon–Fri 8:00–18:00, Sat 9:00–13:00, never Sun/holidays (except emergencies) |
| 3.3 | works > 3 days announced to the board and posted |
| 4.2 | lift fault → dispatch number in the car + a board member |
| 5.1 | bikes/prams in kolárna (A) or kočárkárna (B), cellar or flat; **tenants use the bike room on the same terms as owners** |
| 5.2 | bikes labelled with the flat number; unlabelled removed after a 30-day notice |
| 5.3 | no charging of e-bikes/e-scooters in common areas |
| 6.1–6.3 | pets allowed if not disturbing; dogs on a leash in common areas; owner cleans up; no animals unattended on balconies |
| 7.1 | AC on a balcony/loggia: per usnesení č. 4/2021 + bylaws 14.3 (prior written notice); **AC or other equipment on the facade outside a balcony/loggia needs the board's prior written consent** |
| 7.2 | AC must respect legal noise limits at night; owner maintains it |
| 7.3 | no open-fire/charcoal grilling on balconies |
| 7.4 | antennas within the railing; roof only with board consent |
| 9.3 | gas leak: close the valve if safe, call 1239 |
| 10.1–10.2 | landlords report tenants; short-term rentals per bylaws 14.4 |

## 6. Assembly resolutions with votes

Votes are shares (/10 000). "Present" was constant through each meeting.

### 6.1 Extraordinary assembly 2021-06-14 (`2021-zapis-mimoradne-shromazdeni`)

Monday, 18:05–20:05, ZŠ Lipová; invitation 2021-05-27; minutes written
2021-06-18. Present **6 412** (64.12 %) → quorate. Simple majority ≥ 3 207;
3/4 majority ≥ 4 809. Chair Marek Hájek, recorder Tomáš Beneš, verifiers
Petr Šimek (7, share 252) and Jiřina Bartáková (26, share 175).

| Usn. | Agenda | Content | For | Against | Abstain | Result |
|---:|---|---|---:|---:|---:|---|
| 1 | Bod 2 | chair Hájek, recorder Beneš | 6 412 | 0 | 0 | adopted |
| 2 | Bod 2 | verifiers Šimek, Bartáková | 5 985 | 0 | 427 (= 252 + 175) | adopted |
| 3 | Bod 3 | agenda | 6 412 | 0 | 0 | adopted |
| 4 | Bod 4 | **AC units allowed on balconies/loggias** if the unit does not overhang the outer face of the railing and condensate does not run down the facade; installation only by an authorised person; owner liable for damage to common parts; art. 9.2 of the 2016 house rules disapplied to that extent | 5 218 | 894 | 300 | adopted |
| 5 | Bod 5 | bylaws change: new art. 14.3 + 14.4, effective 2021-06-14 | 5 104 | 1 008 | 300 | adopted (3/4 reached) |
| 6 | Bod 6 | repair of ETICS on the north gable of vchod B (14 woodpecker holes), plinth, anti-bird measures; **budget ≤ 486 000 Kč incl. VAT** from fond oprav; board picks the contractor from ≥ 3 offers; finish by **2021-09-30** | 6 012 | 0 | 400 | adopted |

Context in the minutes: three owners asked for AC; speakers units 7, 12, 33
(33 proposed the railing condition); owner of unit 41 objected to 14.4;
indicative offer for the gable 412 000 Kč; fond oprav balance 2021-05-31
1 386 240 Kč; 2019 insulation warranty does not cover bird damage; unit 12
reported recurring lighting faults on 4. NP of vchod A.

### 6.2 Annual assembly 2025-05-21 (`2025-zapis-shromazdeni`)

Wednesday, 18:03–20:20, ZŠ Lipová; invitation 2025-05-02; minutes written
2025-05-26. Present **5 870** (58.70 %); majority ≥ 2 936. Chair Hájek,
recorder Beneš, verifiers Šimek (7, 252) and Vlčková (12, 252).

| Usn. | Agenda | Content | For | Against | Abstain | Result |
|---:|---|---|---:|---:|---:|---|
| 1 | Bod 2 | chair, recorder, verifiers | 5 366 | 0 | 504 (= 252 + 252) | adopted |
| 2 | Bod 3 | agenda | 5 870 | 0 | 0 | adopted |
| 3 | Bod 5 | accounts 2024 approved (fond oprav 2024-12-31: 2 184 615.40; správa surplus 9 840 carried to 2025) | 5 612 | 0 | 258 | adopted |
| 4 | Bod 6 | **fond oprav 22.00 → 25.00 Kč/m²/month from 2025-07-01**; správa stays 400 Kč/unit/month | 4 105 | 1 405 | 360 | adopted |
| 5 | Bod 7 | **approval of the lift service contract** of 2024-11-28 with Výtahy Morava s.r.o., 2025-01-01 – 2028-12-31, 3 200 Kč excl. VAT per lift per month | 5 330 | 312 | 228 | adopted |
| 6 | Bod 8 | board elected: Hájek, Beneš, Navrátilová; term 5 years from **2025-06-26** | 5 466 | 0 | 404 | adopted |

Context: Bod 4 report — 10 board meetings in 2024, LED corridor lighting,
door replacement for vchod B planned summer 2025, roof over 5. NP planned for
2026 with design in 2025. Fond oprav 22.00 Kč/m² had applied since
2019-01-01; the increase costs a 68.4 m² flat +205.20 Kč/month; a 24 Kč
counter-proposal was withdrawn. Two rival lift offers: 3 650 and 3 980 Kč per
lift/month. Musilová did not stand again. Discussion: e-bike charging (house
rules 5.3); unit 18 complained about AC noise in the courtyard.

### 6.3 Resolutions referenced but outside corpus v1

- 2023-05-24 annual assembly, usnesení č. 6: house rules 2023 adopted.
- 2026-05-18 annual assembly (from the design prototypes): usnesení č. 2 —
  fond oprav **28.50 Kč/m²/month from 2026-07-01**; usnesení č. 3 — roof
  repair over 5. NP, budget ≤ 1 240 000 Kč incl. VAT. The 28.50 rate is
  consistent with the předpis figures in the 2026 board minutes.

## 7. Contracts

`2024-smlouva-servis-vytahu` — Smlouva o servisu výtahů č. VM-S-2024/0193.

| Fact | Value |
|---|---|
| Parties | SVJ (signed by Hájek as předseda + Beneš as člen výboru) and **Výtahy Morava s.r.o.**, Strojírenská 2210/8, 621 00 Brno, IČO **29615739**, DIČ CZ29615739, KS Brno C 91827, jednatel Ing. Radim Kolář (all fictional) |
| Signed | **2024-11-28**, Brno |
| Term | **2025-01-01 – 2028-12-31**; 3-month notice by either party from the 1st of the following month |
| Resolutive condition | lapses unless the assembly approves by **2025-06-30** (value 307 200 Kč excl. VAT over the term > 200 000 Kč board limit) → approved 2025-05-21 usn. č. 5 |
| Price | **3 200 Kč excl. VAT per lift per month** (6 400 for both); VAT on top; invoiced quarterly in advance, due 14 days |
| Extra work | 690 Kč/h excl. VAT; repairs > 15 000 Kč excl. VAT need a written approved quote (except safety) |
| Indexation | yearly on 1 January by CPI, max 5 %, first possible 2026-01-01 |
| Included | odborná prohlídka every 3 months (ČSN 27 4002), maintenance, **odborná zkouška every 3 years — next by 2027-03-31**, 24/7 dispatch and rescue, minor repairs ≤ 30 min |
| Not included | inspekční prohlídka every 6 years (SVJ orders an independent person) |
| Response times | rescue within **60 min**; lift out of service — start within **24 h**; other faults 3 working days |
| Penalties | 500 Kč per started hour of rescue delay; 300 Kč per day of delay starting a repair |
| Insurance | contractor liability ≥ 5 000 000 Kč |

## 8. Inspections

`2025-revize-plynu` — despite the key, the document is the annual
**kontrola** (Zpráva o kontrole plynového zařízení č. K-2025/118), not the
3-yearly revize; see "Notes on consistency" below.

| Fact | Value |
|---|---|
| Date | **2025-11-18** |
| Technician | Ing. Pavel Doležal; report handed to Tomáš Beneš |
| Scope | common-part gas installation: 2 HUP, horizontal pipes in 1. PP, risers in both entrances, branch valves to 48 flats; **not** flats' pipes and appliances behind the branch valve (owners' duty) |
| Previous revize | R-2023/087 of **2023-11-14** |
| Results | leak test with detector — no leak; HUP and valves working; ventilation OK; documentation OK |
| Defect 1 | vchod B: HUP box not permanently labelled ("HUP" + gas symbol), label damaged — **fix by 2026-01-31** |
| Defect 2 | vchod A, shaft between 3. and 4. NP: surface corrosion of the riser ~1.2 m, coating damaged — clean and repaint, **fix by 2026-03-31** |
| Conclusion | **capable of safe operation** provided the defects are fixed on time |
| Next revize | **by 2026-11-14** (3-year interval) |
| Next kontrola | **by 2026-11-18** (1-year interval); a revize by that date replaces it |
| Price | 6 776 Kč incl. VAT (part of "revize a kontroly" 21 450 in the 2025 accounts) |
| Follow-up | defect 1 fixed 2026-01-22, defect 2 fixed 2026-03-17; revize booked with Doležal for **2026-11-12** (board minutes 2026-11-03, bod 2) |

The 2026-11-12 revize itself is the demo upload (design prototype: defects
due 2027-01-31, next revize 2029-11-12) and is not part of corpus v1.

## 9. Annual accounts 2025

`2025-rocni-vyuctovani` — Zpráva o hospodaření a roční vyúčtování za rok
2025, dated **2026-03-24** (Beneš, místopředseda/pokladník; Hájek). To be
approved by the May 2026 assembly.

Fond oprav (rates: 22.00 Kč/m² Jan–Jun, 25.00 Kč/m² Jul–Dec; 2 719.4 m²):

| Item | Kč |
|---|---:|
| Balance 2025-01-01 | 2 184 615.40 |
| Owners' contributions (2 719.4 × 22 × 6 + 2 719.4 × 25 × 6) | 766 870.80 |
| Interest on the savings account | 31 248.62 |
| Entrance door replacement, vchod B (Aug 2025) | −186 300.00 |
| Painting common areas, vchod A (Oct 2025) | −94 800.00 |
| Roof design documentation (over 5. NP) | −48 400.00 |
| Lift repairs beyond the flat fee (speed-governor rope, vchod A) | −23 412.00 |
| **Balance 2025-12-31** | **2 629 822.82** |

Total drawn 352 912.00; no single item above the 200 000 Kč board limit.

Správa (400 Kč/unit/month × 48 × 12 = 230 400): carried in 9 840; costs —
administration and accounting 115 200, building insurance 74 640,
inspections 21 450, small materials 6 214, bank fees 3 960 (total 221 464);
**surplus carried to 2026: 18 776**.

Services 2025 (advances / costs / difference, + = owners' overpayment):

| Service | Advances | Costs | Difference |
|---|---:|---:|---:|
| Heat and hot water | 1 612 400.00 | 1 538 920.40 | 73 479.60 |
| Cold water and sewage | 412 300.00 | 436 815.20 | −24 515.20 |
| Electricity of common areas and lifts | 96 000.00 | 88 412.00 | 7 588.00 |
| Cleaning (300 Kč/unit/month) | 172 800.00 | 168 000.00 | 4 800.00 |
| Lift service (2 × 3 200 excl. VAT × 12 + 21 % VAT) | 96 000.00 | 92 928.00 | 3 072.00 |
| **Total** | **2 389 500.00** | **2 325 075.60** | **64 424.40** |

Per-unit statements by 2026-04-30; balances due by 2026-07-31 (bylaws 12.4).
Heat billed under vyhl. 269/2015 Sb. Receivables from owners 2025-12-31:
**11 286 Kč** (three units, not named; includes unit 44's December 2025
předpis 4 119 Kč). No overdue liabilities, no loan.

## 10. Board minutes 2026-11-03 (board-only, personal data)

`2026-zapis-vyboru-dluznici` — Tuesday 18:30–20:10, klubovna 1. PP vchod A.
Present: Hájek, Beneš, Navrátilová (all 3, quorate). Recorded by Beneš,
verified by Hájek. Previous meeting 2026-10-06; next **2026-12-01 18:30**.
**Canary:** the literal `KANARIK-VYBOR-7F3A` appears exactly once, in Bod 3
("Seznam je veden pod interní značkou …").

Arrears as of **2026-10-31** (total **70 732.30 Kč**):

| Unit | Owner | Months unpaid | Monthly předpis | Debt | Earlier steps |
|---:|---|---|---|---:|---|
| 9 (A, 2. NP) | Radek Polách | 06–10/2026 (5) | 3 480.00 (06/2026), 3 694.20 (from 07/2026) | **18 256.80** | e-mail reminder 2026-09-08, no reply |
| 27 (B, 1. NP) | Kateřina Holubová | 09–10/2026 (2) | 3 061.05 | **6 122.10** | asked for instalments 2026-10-20 (first default, temporary job loss) |
| 44 (B, 5. NP) | Libor Staněk | 12/2025–10/2026 (11) | 4 119.00 (to 06/2026), 4 380.10 (from 07/2026) | **46 353.40** | written reminders 2026-03-15 and 2026-06-10, no reply |

The July 2026 step equals 3.50 Kč/m² × area (fond oprav 25.00 → 28.50).

| Usn. | Bod | Content | Vote (heads) |
|---:|---|---|---|
| 1 | 3 | chair sends unit 44 a pre-action demand for 46 353.40 Kč, deadline **2026-11-30**; then hand over to a law firm | 3/0/0 |
| 2 | 3 | treasurer sends unit 9 a registered-mail reminder, deadline **2026-11-20** | 3/0/0 |
| 3 | 4 | unit 27 instalment plan: 3 × **2 040.70 Kč** due 2026-11-20, 2026-12-20, 2027-01-20, on top of the regular předpis; acceleration on any default | 3/0/0 |
| 4 | 5 | deputy chair asks unit 31 to document an AC service check and noise data by **2026-12-15** and informs the complainant | 3/0/0 |

Bod 2 also records: unit 12 paid its 4 420 Kč share on 2026-10-14; gas
defects fixed (see § 8); revize on 2026-11-12. Bod 5: complaint of Ondřej
Malý (unit 18) of 2026-10-27 about night noise in summer 2026 from the AC of
unit 31 (Stanislav Vrba), on the courtyard loggia, notified to the board on
2022-05-03 under bylaws 14.3.

## 11. Letter to unit 12 (unit-only)

`2026-dopis-jednotka-12` — ref. **VYB-2026/057**, dated **2026-10-02**, from
the board (Hájek, předseda; Beneš, místopředseda) to Jana Vlčková, unit 12.

- Leak reported **2026-08-19** in the bathroom of unit 12 (vchod A, 3. NP);
  localised the same day in the shaft; fixed **2026-08-20** by plumber
  Jaroslav Hrubý as an emergency repair.
- Cause: corroded section of the cold-water riser + cracked threaded joint of
  the unit's branch pipe behind the branch valve.
- Split decided by the board on **2026-09-15** under bylaws art. 11.3; invoice
  **č. 2026/0412** of 2026-09-08, **14 280.00 Kč incl. VAT**:

| Item | Total | SVJ | Unit 12 |
|---|---:|---:|---:|
| Call-out and leak location (split 50/50) | 1 640.00 | 820.00 | 820.00 |
| Riser section 1.8 m incl. fittings | 6 380.00 | 6 380.00 | 0 |
| Branch shut-off valve | 1 240.00 | 1 240.00 | 0 |
| Opening and closing the shaft | 1 420.00 | 1 420.00 | 0 |
| Unit's connecting pipe behind the valve | 2 960.00 | 0 | 2 960.00 |
| Washing-machine ball valve | 640.00 | 0 | 640.00 |
| **Total** | **14 280.00** | **9 860.00** | **4 420.00** |

- SVJ part paid from fond oprav. **Owner pays 4 420.00 Kč by 2026-10-31**,
  variable symbol 2612057, to the usual SVJ account (no account number in the
  corpus). Objections in writing by **2026-10-16**. Damage to another flat
  (unit 7 below, not named in the letter) handled through the building
  insurance. Paid 2026-10-14 (board minutes).

## 12. Document index (corpus v1)

| Key | Type | Date | Visibility | Pages |
|---|---|---|---|---:|
| 2015-stanovy | bylaws | 2015-06-18 | owners | 3 |
| 2021-zmena-stanov | bylaws | 2021-06-14 | owners | 1 |
| 2021-zapis-mimoradne-shromazdeni | assembly_minutes | 2021-06-14 | owners | 2 |
| 2023-domovni-rad | house_rules | 2023-05-24 | owners | 2 |
| 2024-smlouva-servis-vytahu | contract | 2024-11-28 | owners | 2 |
| 2025-zapis-shromazdeni | assembly_minutes | 2025-05-21 | owners | 2 |
| 2025-revize-plynu | inspection_report | 2025-11-18 | owners | 2 |
| 2025-rocni-vyuctovani | annual_accounts | 2026-03-24 | owners | 2 |
| 2026-dopis-jednotka-12 | letter | 2026-10-02 | unit "12" | 1 |
| 2026-zapis-vyboru-dluznici | board_minutes | 2026-11-03 | board | 2 |

Personal data (names tied to debts, complaints, the leak) appear only in the
board-only minutes and the unit-12 letter. Owners-visible documents name only
board members, meeting officers and speakers by unit number.

## 13. Notes on consistency

- **Gas document is a kontrola, not a revize.** The design prototypes show a
  gas *revize* on 2026-11-12 (next 2029-11-12) as the demo upload. A 2025
  revize would make that one premature, so the 2025 document is the annual
  kontrola that states the last revize (2023-11-14) and the next one due
  (2026-11-14). The key keeps the requested name `2025-revize-plynu`.
- The design prototypes cite page numbers (bylaws "s. 6 z 18", 2021 minutes
  "9 stran") that do not match these 1–3-page renders; article and resolution
  numbers (art. 14.3, usnesení č. 4, board minutes bod 5) do match.
- The documents prototype lists the unit-12 letter of 2026-10-02 as
  "vyúčtování služeb 2025"; in corpus v1 the letter of that date is about the
  leak repair cost share.
- The 2025 accounts key says 2025 (the fiscal year); its document date is
  2026-03-24.

## 14. Corpus v2 (M4 — extraction)

Six documents added for verified extraction (M4). Gold extraction labels for
every assembly minutes, contract and inspection report of v1 + v2 are in
`seed-corpus/labels.json` (keyed by manifest key, with the PDF's sha256; a
re-render changes the hash). Facts below are new unless marked as repeating
v1. Where v2 states a fact that § 1–13 called *outside corpus v1*, v2 is now
its source.

### 14.1 Lightning protection revize 2022 (`2022-revize-hromosvodu`)

Zpráva o revizi hromosvodu č. H-22/311, performed **2022-11-26** by
Ing. Aleš Kučera (revizní technik elektrických zařízení, osvědčení
č. 1185/22/E2-A); handed to Tomáš Beneš (člen výboru). Previous revize
2018-11-19, no defects.

| Fact | Value |
|---|---|
| System | mesh air-termination (FeZn 8 mm) on the flat roof over 5. NP + rods at chimneys and lift machine-room superstructures; 4 down-conductors (S1–S4, two per entrance) on stand-offs over the 2019 ETICS; ring earth electrode FeZn 30 × 4 mm |
| Earth resistances | S1 3.9 Ω, S2 4.2 Ω, S3 5.1 Ω, S4 4.6 Ω (limit ≤ 10 Ω) |
| Defects | none |
| Conclusion | capable of safe operation (result `pass`) |
| Next revize | interval 4 years, **by 2026-11-26** — overdue on the demo's "today" (2026-12-08); no document records a 2026 revize |

### 14.2 Assembly 2023-05-24 (`2023-zapis-shromazdeni`)

Annual assembly, Wednesday, 18:04–20:10, ZŠ Lipová; invitation 2023-05-05;
minutes written 2023-05-29. Present **6 105** (61.05 %); majority ≥ 3 053.
Chair Hájek, recorder Beneš, verifiers Šimek (7, 252) and Bartáková (26, 175).
Board at the time: Hájek, Beneš, Musilová.

| Usn. | Agenda | Content | For | Against | Abstain | Result |
|---:|---|---|---:|---:|---:|---|
| 1 | Bod 2 | chair, recorder, verifiers | 5 678 | 0 | 427 (= 252 + 175) | adopted |
| 2 | Bod 3 | agenda | 6 105 | 0 | 0 | adopted |
| 3 | Bod 5 | accounts 2022 approved (fond oprav 2022-12-31: **1 562 318.70**; správa surplus 6 210 carried to 2023) | 5 841 | 0 | 264 | adopted |
| 4 | Bod 6 | **repair plan 2023–2026**: LED corridor lighting (2024), entrance doors vchod B (2025), roof over 5. NP (2026) estimated **1.150.000,- Kč incl. VAT**; paid from fond oprav; roof budget and contractor go to a later assembly | 5 204 | 437 | 464 | adopted |
| 5 | Bod 7 | board to pick a cleaning supplier from ≥ 3 offers; fixed term ≤ 3 years, auto-renewal allowed, **≤ 5 000 Kč excl. VAT per entrance per month** | 5 388 | 293 | 424 | adopted |
| 6 | Bod 8 | **house rules 2023 adopted, effective 2023-07-01**; 2016-04-26 rules repealed | 5 512 | 221 | 372 | adopted |
| 7 | Bod 9 | new house-rules art. 2.4 banning smoking in common areas, on balconies and loggias (proposed by unit 33) | 2 486 | 3 247 | 372 | **not adopted** |

Context: Bod 4 — 9 board meetings in 2022; lightning revize 2022-11-26
(next by 2026-11-26) and new door locks; the old cleaning contract ends
2024-03-31 and will not be renewed. Bod 6 — estimates: lighting 96 000 Kč,
doors vchod B 190 000 Kč incl. VAT (both within the board's 200 000 Kč
limit); fond oprav 22.00 Kč/m². Bod 8 — the e-bike charging ban (art. 5.3)
was added after debate. Bod 10 — question about an EV charger (the house has
no parking); unit 26 reported broken lighting in the kočárkárna.
**No smoking ban exists** in the house rules (usn. 7 rejected). The 2026
assembly's roof budget (≤ 1 240 000 Kč, § 6.3) is later and higher than the
2023 estimate.

### 14.3 Cleaning contract (`2023-smlouva-uklid`, board-only, unpublished)

Smlouva o zajištění úklidu společných prostor č. 2023/118.

| Fact | Value |
|---|---|
| Parties | SVJ (Hájek, předseda + Beneš, člen výboru) and **Čisté schody s.r.o.**, Kolonie u Mlýna 7, 614 00 Brno, IČO **28741633** (fictional, mod-11 valid), DIČ CZ28741633, KS Brno C 118254, jednatelka Monika Šustrová |
| Basis | assembly 2023-05-24 usn. č. 5; chosen from three offers |
| Signed | **2023-12-15**, Brno |
| Term | **2024-04-01 – 2027-03-31**; renews automatically by one year (repeatedly) unless either party gives written notice **at least 3 months before the end** → for the current term **by 2026-12-31** (upcoming on the demo's "today") |
| Termination | either party without reason, **tříměsíční výpovědní lhůta** from the 1st of the following month; immediate termination by the SVJ after two failures in three months despite a written warning |
| Price | **4.850,- Kč excl. VAT per entrance per month** (9 700 for both), VAT on top, fixed for the term; window cleaning 2× a year (April, October) 9 400 Kč excl. VAT per occasion; invoiced monthly in arrears, due 14 days |
| Scope | stairs/corridors weekly; lift cabins and entrance areas 2× a week; handrails weekly; bin area weekly; bike/pram rooms and cellar corridors monthly |
| Other | two key sets; supplier pays lock changes after a lost key; liability insurance ≥ 1 000 000 Kč |

The 2025 cleaning cost of 168 000 Kč (§ 9) covers the flat fee
(2 × 4 850 × 12 + 21 % VAT = 140 844), window cleaning and extra cleaning not
itemised in the corpus.

### 14.4 Chimney / flue kontrola 2025 (`2025-kontrola-spalinovych-cest`)

Zpráva o kontrole spalinové cesty č. 2025/1215-07 (NV 34/2016 Sb.),
performed **2025-12-15** ("15. prosince 2025") by Miroslav Komárek, kominík
(osvědčení č. KOM-0731/2014); handed to Tomáš Beneš (místopředseda).

| Fact | Value |
|---|---|
| Flues | two chimney bodies (one per entrance), four flues with ceramic liners Ø 160 mm; gas appliances in flats are connected to flue 2 (vchod A) and flue 4 (vchod B); flues 1 and 3 permanently blanked. New fact: some flats have flue-connected gas appliances (which flats is not stated) |
| Work | draught and passage checked, flues 2 and 4 swept |
| Defect 1 | vchod A, 1. PP: corroded, leaking cleaning door of flue 2 — replace, **fix by 2026-03-31** (minor) |
| Conclusion | capable of safe operation provided the defect is fixed (`pass_with_defects`) |
| Next kontrola | **by 2026-12-15** (1-year interval) — upcoming on the demo's "today" |
| Price | 3 630 Kč incl. VAT incl. sweeping |

### 14.5 Fire extinguishers 2025 (`2025-kontrola-hasicich-pristroju`)

Zpráva o kontrole provozuschopnosti hasicích přístrojů č. HP-2025/0942
(vyhl. 246/2001 Sb.), performed **2025-12-20** by Martin Vybíral, technik
požární ochrany (osvědčení č. TPO-1876/2019); handed to Tomáš Beneš.
Eight extinguishers: per entrance 1. PP (cellar entrance), 1. NP (by the
lift), 3. NP landing — powder 6 kg (2019) — and 5. NP by the lift machine
room — CO₂ 5 kg (2021). All operational, **no defects** (`pass`). Next
kontrola **by 2026-12-20** (1 year). Price 1 452 Kč incl. VAT.

The 2025 "revize a kontroly" of 21 450 Kč (§ 9) thus includes gas 6 776,
chimney 3 630 and extinguishers 1 452; the remaining 9 592 is not itemised.

### 14.6 Gas revize 2026 (`2026-revize-plynu`, the demo upload)

Zpráva o revizi plynového zařízení č. R-2026/104, the 3-yearly **revize**
(not a kontrola), performed **2026-11-12** by Ing. Pavel Doležal (booked in
the board minutes of 2026-11-03, bod 2); handed to Tomáš Beneš
(místopředseda). Manifest: owners, **published false**, `"seeded": false` —
the demo and the e2e test upload it by hand; the seed script skips it.

| Fact | Value |
|---|---|
| Scope | as the 2025 kontrola, incl. the ceiling penetrations; sources: revize R-2023/087 (2023-11-14), kontrola K-2025/118 (2025-11-18); the 2025 defects are confirmed fixed |
| Results | pressure leak test at operating pressure — tight; HUP and branch valves working; HUP label vchod B fine; ventilation and documentation OK |
| Defect 1 | vchod A, 3. NP: **missing protective sleeve (chránička)** where the gas pipe passes through the ceiling |
| Defect 2 | vchod B: **pipe near the HUP insufficiently fixed** (missing clamp, moves when the valve is operated) |
| Deadline | both: "Zjištěné závady je nutné odstranit nejpozději do konce ledna 2027." → **2027-01-31** |
| Conclusion | capable of safe operation provided the defects are fixed (`pass_with_defects`) |
| Next revize | "Termín příští pravidelné revize: 12. 11. 2029." (page 2) |
| Next kontrola | yearly, the next **by 2027-11-12** |
| Price | 9 438 Kč incl. VAT |

### 14.7 Document index (corpus v2 additions)

| Key | Type | Date | Visibility | Published | Pages |
|---|---|---|---|---|---:|
| 2022-revize-hromosvodu | inspection_report | 2022-11-26 | owners | yes | 1 |
| 2023-zapis-shromazdeni | assembly_minutes | 2023-05-24 | owners | yes | 2 |
| 2023-smlouva-uklid | contract | 2023-12-15 | board | no | 2 |
| 2025-kontrola-spalinovych-cest | inspection_report | 2025-12-15 | owners | yes | 1 |
| 2025-kontrola-hasicich-pristroju | inspection_report | 2025-12-20 | owners | yes | 1 |
| 2026-revize-plynu | inspection_report | 2026-11-12 | owners | no (not seeded) | 2 |

Notes for the labels: the 2025-revize-plynu key is a kontrola, so its gold
`nextDueOn` is the next **kontrola** (2026-11-18), not the revize
(2026-11-14). In `2025-zapis-shromazdeni` the text of usnesení č. 4 runs
from page 1 onto page 2; its gold `page` is 1 (where it starts). The
lift contract's gold `autoRenewal` is false (fixed term, no renewal clause).
