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

Choose **Mallman** from the relay browser script dropdown. The settings form edits the same seven per-character values as the gCLI. Saving settings does not submit any prices. Review again after changing settings or rules.

Run `mallman` in the gCLI and open Mallman, or click **New preview**. Uncheck unwanted rows and click **Apply selected** to submit the rest immediately. The header checkbox toggles all rows. The summary tracks the gross cuts against the run cap. Flagged items cannot be selected. Checkbox edits apply only to this form submission and are lost on reload. Use the most recently loaded tab.

For an entirely gCLI workflow, use one reject command per item.

    mallman
    mallman reject seal tooth
    mallman reject shadow glass
    mallman accept seal tooth
    mallman apply reviewed

Reject and accept take an exact name or numeric ID. They affect only the current preview. Plain apply refuses to run with pending rejections. Start a new preview to discard them. Reviewed application uses the preview's settings and rechecks the selected items, including prices, quantities, eligibility and gross cuts. If any selected proposal no longer matches, the batch stops before submission. The usual market cache lifetimes still apply.

A preview expires after 15 minutes. A new ordinary preview replaces it. The daily guard applies to both interfaces. Use `mallman apply reviewed override` for an intentional second batch using gCLI selections. Relay checkbox edits do not carry over to this command.

## First run

    mallman
    mallman flagged
    mallman debug
    mallman exclude Mr. Accessory
    mallman apply

Only apply submits repricing. Plain apply builds a new plan. Use apply reviewed for the saved selection. Review flagged items manually. The preview and apply commands can produce different results if the market or inventory changes. Run one instance at a time.

- **debug** prints excluded and unchanged items too.
- **flagged** shows only warnings and totals. Cannot combine with apply.
- **refresh** requests fresh mall and Pricegun data.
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

Include clears only the exclusion. Remove clears every rule for that item. Direction rules replace each other. Margin is a signed integer percentage of the mall price added to the target, from -99 to 1000. Fixed and margin are mutually exclusive. Floor and ceiling constrain targets. All regular safety checks still apply to fixed targets. Prices at or above 999,999,999 Meat are reserved and skipped.

## Safety settings

Use `mallman settings` to inspect defaults and `mallman set maxdrop=20 stackcap=50000` to persist changes. Use `mallman apply maxdrop=20` for one run. Values are nonnegative integers.

| Setting | Default | Meaning |
|---|---:|---|
| maxdrop | 30 | Maximum percentage reduction from current price and highest listing observed today or in the prior seven UTC days |
| discount | 25 | Maximum percentage below Pricegun for a reduction |
| mingap | 1000 | Minimum absolute gap in Meat for each of the two percentage checks above |
| minvolume | 5 | Below this volume, reductions over 10% are blocked even for small price gaps |
| stackcap | 100000 | Maximum reduction in listed value per stack |
| runcap | 500000 | Maximum gross reduction across approved stacks. Increases never offset this cap |
| minchange | 1 | Ignore smaller per-copy differences in Meat |

The target uses KoLmafia's bulk mall snapshot, reused for up to one minute. Individual prices older than five minutes or below the legal minimum are flagged. The script does not inspect competing sellers or remove your own listings from market data.

Pricegun receives numeric item IDs in batches. The reference is the lower median of positive daily chart prices with sales, requiring three trading days. Volume sums units across those returned days. No reliable quote blocks all decreases but allows increases. Quotes last 24 hours, missing quotes one hour. Request failure or an unrecognized batch stops the run before store changes.

The script refreshes the shop and checks planned prices and quantities again before submission. KoL batches are not atomic. Intent is saved before submission and results are verified afterwards. An interrupted submission can leave unverified entries. Inspect history and preview undo before retrying.

Per-character JSON files in KoLmafia's data directory use the prefix `mallman-PLAYERID-`. Back up rules, settings and state before moving installations. Observations include daily peak listing price, latest mall price, Pricegun reference and volume. They measure listings, not realized revenue.

## Tests

Run `node --test` with Node 22 or newer. Tests mock KoLmafia and Pricegun and never access a live store.
