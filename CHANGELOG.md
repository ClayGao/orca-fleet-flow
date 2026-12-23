# Changelog

## 0.2.0

The editor tab is now a whiteboard you can work from, and the sidebar has the same look. **Fleet Flow can now send text to your agents, from both the board and the sidebar. It does so only when you answer a question, in either place, or send a message on the board or in the sidebar's full view.**

- The editor tab has its own board: chats, work items, workspaces with their agents, and the agents those started, from left to right.
- Everything is open: running agents show their conversation, and work items show their newest comment.
- Questions that wait for you are yellow cards with their background and options. Pick one, pick several, or type your own answer.
- An answer goes out after 3 seconds, and Undo stops it until then.
- Write to an agent on its card: Enter sends, Shift+Enter starts a new line. The button in a card's corner makes the conversation larger.
- Permission prompts are never answered from Fleet Flow. "Answer in Orca" takes you there.
- An Activity list shows what needs you, what runs, what just failed and what just finished. Click a row to go to its card.
- Click "need you", "running" or "waiting" in the toolbar to go to the first one.
- Drag cards where you want them. They stay there after a restart, Tidy up restores the default layout, and Undo brings yours back.
- Move around by scrolling or dragging, zoom with Cmd or Ctrl and scroll or by pinching, and press `0` to see everything or `1` for 100%.
- Fold a card to its title with the arrow in its corner. "Collapse all" and "Expand all" in the bottom bar fold or open every card, and each undoes the other. A folded card stops reading its conversation, unless its agent waits for you.
- The pin on a card keeps it open: Collapse all and a restart leave it open, and a pinned agent card stays on the board after its agent ends. Folded and pinned cards are remembered.
- Right-click a card, or the background, for a menu of what the board already does: Keep open, Collapse or Expand, the larger conversation, Go to this card, Open in Orca, its pull request, Put back in place, Expand all, Collapse all, See all, Tidy up and the Activity list. Shift+F10 opens it from the keyboard, and Ctrl+click on a Mac opens it without dragging the card. Nothing in the menu sends text or runs another `orca` command.
- Two open boards show the same places, folds and pins, and neither writes over what the other saved. Undo takes back only its own page's last step.
- Below 1280 px, the board's messages show above the bottom bar instead of on it.
- In a narrow sidebar or board tab, the three numbers at the top become a coloured mark and a number instead of being cut off. The full words are in the tooltip.
- Lines move only while the agent at their end is running.
- Cards do not move while you point at them, type, or have an answer counting down.
- The sidebar is new too. It uses the board's cards and colours, one under the other: what needs you, what runs, what failed, what waits, what is done, and the quiet rest folded by repository.
- **Full view.** The button beside "Live" turns the sidebar into the board itself, at any width: the same cards, lines, conversations, answers, folds, pins and menu. Press it again for the list. The sidebar remembers which one you used. Orca does not let a plugin change the sidebar's width, so drag its edge to make it wider.
- You can answer in the sidebar, on the same yellow cards, with the same 3 seconds and Undo. A question answered on one page shows as answered on the other.
- A workspace has the same colour on the board and in the sidebar.
- From 720 px wide the sidebar has two columns. The tree lines, the message lines (✉), the left to right layout and "◆ Your call" are gone from it. The board, and the full view, show how the work is connected.
- With a board in view, a click on a sidebar card shows it on the board at once. Two boards in view both go there. Click it again within 10 seconds to open it in Orca.
- Fleet Flow now runs three more `orca` commands: `bot item show` and `agent read` only read, and `agent send` sends what you answer or type.
- The permissions Orca lists are the same as in 0.1.0. By Orca's own rules, an update that asks for no new access keeps its approval, so Orca should not ask you to approve again.

## 0.1.0

First release.

- A live board in the right sidebar: bots, chats, work items, workspaces, agents and pull requests as small cards, wired parent to child and coloured by state.
- Left to right when the sidebar is wide enough, top to bottom with one line per card when it is not.
- "◆ Your call" on anything waiting for you; quiet branches fold into a line of chips.
- ✉ on a card draws its message lines.
- A click opens a card's workspace, its agent's terminal, the bot's home, or the pull request.
- The same board as an editor tab, from "Fleet Flow Board (works in a split)" in the + menu.
- A status bar item: "N running · N waiting", or "idle", amber when something waits for you.
- Reads Orca through eight read-only `orca` CLI commands, keeps only an allowlist of fields, and never types into a terminal, sends a message or dispatches work.
