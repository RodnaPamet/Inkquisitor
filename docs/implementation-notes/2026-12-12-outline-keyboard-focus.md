# 2026-12-12 — The windowed list follows keyboard focus (issue #112)

## Design

The E2E walk in `tests/e2e/manuscript-long-outline.spec.ts` (Tab from Scene 1's link down a 160-scene outline until
Scene 30's link holds focus) failed intermittently on CI: it ran out of presses without reaching Scene 30. That was
not a flaky test. It was the product throwing a keyboard user out of the outline.

`VirtualizedList` wraps react-window 2's `List`, which moves its window ONLY when the scroller's `scroll` event
arrives. The browser dispatches that event with its next rendering frame, and react-window's state update from it is
scheduled behind it. Tab moves focus to the next focusable element in the DOM. Focusing a row near the bottom of the
window scrolls it into view, but until the scroll event has been handled the rows after it do not exist; a Tab
pressed in that gap leaves the list from its last rendered row, crosses everything after the list on the page, wraps
round to the top and comes back in at the first scene. On a busy runner the gap is wide enough for the next press.

Reproduced by making the gap explicit: an init script that holds back every trusted `scroll` event of the outline and
dispatches it again after a delay. Against the old build, a delay of 300 ms failed the walk 3 times in 4 and a delay of
1,000 ms 4 times in 4; a focus log showed focus leaving at the window's last row ("Delete Scene 12"), passing through
the page's own controls, blurring to the document and wrapping. Without the delay, once in a fast walk (120 presses
in a row) focus fell out of the list 64 presses early. With the fix, four runs at each of 100, 300 and 1,000 ms all reach Scene
30 in the minimum number of presses with no press outside the list, and the spec passes 16 times in 16 with the
browser pinned to one CPU beside two busy loops.

The fix is in the primitive, so every windowed list gets it:

- The wrapper listens for `focus` and `blur` (React's `onFocus` / `onBlur` are `focusin` / `focusout`). On focus it
  reads the focused row's index from the `data-react-window-index` attribute react-window sets on every row, and
  keeps it in state; when focus leaves the list it is cleared.
- `onRowsRendered` reports the window react-window currently believes is visible.
- The overscan passed to react-window is widened by exactly what puts `overscanCount` rows on either side of the
  focused row inside the rendered range: `max(0, focused + overscan − visibleStop, visibleStart − (focused −
  overscan))`. react-window recomputes its range from the live scroll offset when the overscan changes, so the new
  rows are rendered at once. A focus event is discrete, so React commits that render before the next key is handled.
- Once the scroll event catches up the focused row is inside the visible range and the extra overscan is zero again.

## Files

| File | Role |
| --- | --- |
| `src/components/ui/virtualized-list.tsx` | The focus-following overscan, and the header's account of why |
| `tests/rendered/virtualized-list.test.tsx` | Rows past and before a focused row render with no scroll event; nothing is widened once focus leaves |
| `tests/e2e/manuscript-long-outline.spec.ts` | The walk now fails naming the press where focus left the list; a second test delays every scroll event by a second |
| `docs/carve-manifest.md` | The two rows say what changed from inflect's copy |

## Decisions

- **The product, not the test.** Waiting in the test for the window to catch up before each Tab would have hidden
  exactly what an author on a slow machine meets. The test now asserts the stronger property (focus never leaves the
  list on the way) and holds it under a scroll that is a whole second late.
- **Overscan, not scrolling.** Calling `scrollToRow` on focus would fight the browser's own focus scroll and
  react-window's. Widening the overscan renders rows and moves nothing; the extra rows are at most `overscanCount`.
- **The row index comes from react-window's attribute.** It is the one stable link from a DOM row to its index; the
  rendered test fails if react-window stops setting it. A row element of a nested list is ignored (the closest
  `[data-virtualized-list]` must be this one).
- **The combobox is unchanged.** It keeps DOM focus on its input, so no row ever receives focus and the overscan is
  never widened.
