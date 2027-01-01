# Replay Review

A browser tool for reviewing a single-period basketball play-by-play feed. It models possession and pending rebounds, flags inconsistent transitions, and shows where a missing rebound would explain an ownership change. The editable example was written for this project and contains fictional teams and events.

[Open the live demo](https://aveeks-dev.github.io/website/replay-review/). The feed is processed in the browser. The model covers a single period and reports inferred transitions separately from events accepted directly from the feed.
Run `python3 -m http.server 8000` here and open localhost:8000. Run the model tests with `node --test model.test.mjs`.

The repair panel exports an audit JSON with the reconstructed feed and a log of inserted and excluded rows. Inferences use the next accepted event’s clock as a placeholder. Applying the proposed events makes the feed internally consistent with the model, while the audit retains the source row references.

## Try a different call

In the fictional sample, row 8 credits AWAY with an offensive rebound while HOME has possession. Trying a defensive rebound implies a missing HOME shot. That gives AWAY the ball and makes the HOME basket at row 9 inconsistent. The scenario changes only one label, keeps the clock and team fixed, then checks all later rows in order. This shows the consequences of a hypothesis without claiming to know what happened.

The comparison download keeps the original array alongside the hypothetical replacement and changed findings. The version 2 repair audit separately preserves the original array, proposed feed and edit log. Row numbers start at 1. Editing the JSON hides both exports until the new input has been analyzed. All processing stays in this tab.
