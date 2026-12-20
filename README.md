# kol-mall-manager

A KoLmafia repricer for items already in your store. It never stocks, buys, removes or autosells items. Preview runs update local observations and caches only. Live changes use the two-argument repriceShop call to preserve purchase limits.

## Install

If KoLmafia has access to the repository, run this in the gCLI.

    git checkout https://github.com/ToastPancake/kol-mall-manager.git

For a private repository on Windows you can instead use authenticated Git in PowerShell from your KoLmafia directory. Choose one installation method.

    git clone https://github.com/ToastPancake/kol-mall-manager.git "$HOME\kol-mall-manager"
    Copy-Item "$HOME\kol-mall-manager\scripts\*" .\scripts\ -Recurse -Force

    Copy-Item "$HOME\kol-mall-manager\relay\relay_Mallman.js" .\relay\ -Force

For manual updates run `git -C "$HOME\kol-mall-manager" pull --ff-only` and repeat both copy commands. Keep both the entry script and the mallman subdirectory.

## Relay browser and one-time rejections

Choose **Mallman** from the relay browser script dropdown. The settings form edits the same nine per-character values as the gCLI. **Save settings** uses KoLmafia’s command queue and returns to this section. The page shows **Settings saved and verified** only when all nine reloaded values match. Check them independently with `mallman settings`. If you edited another tab, reload before saving. Saving settings does not submit any prices. Review again after changing settings or rules.

Run `mallman` in the gCLI and open Mallman, or click **New preview**. Uncheck unwanted rows and click **Apply selected** to submit the rest immediately. The header checkbox toggles only unflagged rows. The summary tracks the gross cuts against the run cap. Flagged prices start unchecked. Check each one individually to approve its warning, including a per-stack warning. The run cap remains in force. Blocked items without a valid target cannot be approved. Click **Save selection** to share checkbox edits with the gCLI without changing prices. Unsaved edits are lost on reload. Use the most recently loaded tab.

For an entirely gCLI workflow, use one reject command per item.

    mallman
    mallman reject seal tooth
    mallman reject shadow glass
    mallman accept seal tooth
    mallman apply reviewed

Reject and accept take an exact name or numeric ID. They affect only the current preview. Use `mallman accept ITEM` to approve a flagged proposal and `mallman apply reviewed` to submit it. Plain apply refuses to run with pending rejections or explicit approvals. Start a new preview to discard them. Reviewed application uses the preview's settings and rechecks the selected items, including prices, quantities, eligibility and gross cuts. If any selected proposal no longer matches, the batch stops before submission. Each selected item gets a fresh rival search. Pricegun uses its normal cache.

A preview expires after 15 minutes. A new ordinary preview replaces it. The daily guard applies to both interfaces. Use `mallman apply reviewed override` for an intentional second batch using gCLI selections. In the browser, check **Override the 24-hour guard** and click **Apply selected**. To switch to the gCLI, first click **Save selection**. Plain `mallman apply override` starts a fresh live scan and does not use the reviewed selection.

## First run

    mallman
    mallman flagged
    mallman debug
    mallman exclude Mr. Accessory
    mallman apply

Only apply submits repricing. Plain apply builds a new plan. Use apply reviewed for the saved selection. Review flagged items manually. The preview and apply commands can produce different results if the market or inventory changes. Run one instance at a time.

- **debug** prints excluded and unchanged items too.
- **flagged** shows only warnings and totals. Cannot combine with apply.
- **refresh** refreshes Pricegun too. Competing listings are always fetched fresh.
- **override** bypasses only the 24-hour guard after a live batch submission, including partial submissions.
- **history** lists the last 30 submitted batches and their verification results.
- **undo** previews restoration of the latest non-undo batch. **undo apply** explicitly restores old prices, bypassing market checks, custom price bounds and the daily guard. It skips excluded items, known failures and changed quantities or prices. It cannot reverse sales. Review carefully, especially if prices have moved.
- **help** prints command syntax.

## Rules

Use an exact tradeable item name or numeric item ID. Values come last.

    mallman exclude seal tooth
    mallman include seal tooth
    mallman floor shadow glass 5000
    mallman ceiling shadow glass 15000
    mallman margin shadow glass 10
    mallman raiseonly pocket wish
    mallman loweronly pocket wish
    mallman fixed seal tooth 150
    mallman rules
    mallman remove seal tooth

Include clears only the exclusion. Remove clears every rule for that item. Direction rules replace each other. Margin is a signed integer percentage of the undercut target added to that target, from -99 to 1000. Fixed and margin are mutually exclusive. Floor and ceiling constrain targets. All regular safety checks still apply to fixed targets. Prices at or above 999,999,999 Meat are reserved and skipped.

## Safety settings

Use `mallman settings` to inspect defaults and `mallman set maxdrop=20 stackcap=50000` to persist changes. Use `mallman apply maxdrop=20` for one run. Values are nonnegative integers except for undercutpct, which accepts up to two decimal places.

For example, `mallman set undercut=50 undercutpct=0.5` cuts the lowest competing price by the smaller of 50 Meat and 0.5%. At 4,000 Meat the target is 3,980. At 20,000 Meat it is 19,950. The percentage amount rounds down to whole Meat. A zero result or either setting at zero matches the rival. The legal minimum, item rules and safety checks still apply.

| Setting | Default | Meaning |
|---|---:|---|
| undercut | 1 | Maximum per-copy undercut in Meat |
| undercutpct | 100 | Maximum undercut as a percentage of the lowest rival price (0–100) |
| maxdrop | 30 | Maximum percentage reduction from current price and highest listing observed today or in the prior seven UTC days |
| discount | 25 | Maximum percentage below Pricegun for a reduction |
| mingap | 1000 | Minimum absolute gap in Meat for each of the two percentage checks above |
| minvolume | 5 | Below this volume, reductions over 10% are blocked even for small price gaps |
| stackcap | 100000 | Maximum reduction in listed value per stack |
| runcap | 500000 | Maximum gross reduction across approved stacks. Increases never offset this cap |
| minchange | 1 | Ignore smaller per-copy differences in Meat |

Each eligible item gets an exact-name KoLmafia searchmall query. The command groups quantities by price without seller IDs. At your price Mallman subtracts your stock, capped by your daily limit, and treats any remaining quantity as competing stock. This assumes your listing appears in the results. A missing own listing can hide a tie, and NPC offers can also appear. Use mallman debug to inspect failed searches. The default target is one Meat below the cheapest visible competing listing, never below the legal minimum. If the lowest rival is at the minimum, you can only tie it. At 46,996 against 46,997, your price stays put. Custom rules can change this target. Without a valid rival, the item is blocked. Large stores can take time to scan. The gCLI shows progress every 25 items.

New preview runs through KoLmafia's command queue and reloads the saved review. It never applies prices. Both interfaces use green for increases, blue for cuts and amber for warning messages.

Pricegun receives numeric item IDs in batches. The reference is the lower median of positive daily chart prices with sales, requiring three trading days. Volume sums units across those returned days. No reliable quote blocks automatic decreases but allows increases. Quotes last 24 hours, missing quotes one hour. Request failure or an unrecognized batch stops the run before store changes.

The script refreshes the shop and checks planned prices and quantities again before submission. KoL batches are not atomic. Intent is saved before submission and results are verified afterwards. An interrupted submission can leave unverified entries. Inspect history and preview undo before retrying.

Per-character JSON files in KoLmafia's data directory use the prefix `mallman-PLAYERID-`. Back up rules, settings and state before moving installations. Observations include daily peak listing price, latest competing price, Pricegun reference and volume. They measure listings, not realized revenue.

## Tests

Run `node --test` with Node 22 or newer. Tests mock KoLmafia and Pricegun and never access a live store.
