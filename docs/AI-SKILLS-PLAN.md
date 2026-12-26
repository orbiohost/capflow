# AI skills, managed in Admin

A skill is a short instruction for one kind of video work ("tighten a podcast", "Diwali offer reel"): when
to use it, how to do it well, which of our tools to use, and, where possible, ready-made steps. Admins make,
import, test and publish them. Every user's Assistant, the AI Editor and connected apps (Claude, ChatGPT)
then use them by themselves. Users can't change them.

## What the check found (2026-12-25)

- There are 117 tools. The Assistant may use 99. The other 18 are left out on purpose (export, scripts,
  making projects, uploads) or because it does that work itself (checkpoints), except ai_video, which is
  worth adding with a clear question before it starts.
- The newest work is known to both: voices with emotion and style, 100 sounds, new transitions, photo cut-out.
- Missing for both, there is no tool at all:
  1. the user's brand kit (logo, colours, fonts). "Apply my brand kit" finds sound and filter tools.
  2. files in the user's Storage, so also what the converter saved there.
  3. reel templates.
- "Make it look professional" and "Diwali offer reel" find no job. The words are matched in English only.
- We already have 16 guides, 9 jobs and 11 styles, but they are in the code: only a developer can change them,
  and the Assistant spends a paid step to read one (Lune Lite almost never does).
- What is sent every time: Lune High about 9,600 tokens of tools and 1,000 of rules; Lune Lite about 4,300.
  Google gives 90% off for text it has just read, Cueito gives nothing off.
- By our prices one more step of Lune High costs roughly 2 to 3 credits. A skill of 500 tokens costs about
  half a credit for a whole request. So a skill pays off when it saves a single step. (Calculated, not
  measured: phase 5 measures it.)

## How it saves credits

1. The right skill is picked by words on our server, in English, Hinglish and Hindi. No AI call, no cost.
   At most two per request, and none when nothing fits well.
2. It goes in with the user's request, not into the fixed rules, so Google's 90% discount is kept.
3. It names the tools and how to call them, so the steps for searching tools and reading guides are not needed.
4. Ready-made steps ("recipe"): a skill can hold a list of real edits with blanks (title, colour, time). The
   model fills in the blanks in one call and our server does the rest, instead of writing every edit itself.
5. Lune Lite gets only the tools its skill needs, as it has no discount for text sent again.
6. Every skill has a size limit (600 tokens, shown while writing).

Most of the saving is in Lune High. A Lune Lite request is already near the lowest price of 1 credit; there
the gain is that more requests succeed without Lune High.

## Admin -> AI skills

- List: name, what it is for, where it came from, on or off, used in 30 days, success, average credits.
  Search, categories, order.
- Editor: name, words that call it, instructions with a size counter, tools picked from a list (wrong names
  can't be saved), recipe, and where it works: Lune Lite, Lune High, AI Editor, connected apps.
- Draft and published are separate, with earlier versions to go back to.
- Try it: type a request and see which skill is picked (free). Then run it on a copy of one of the admin's own
  projects, with and without the skill: pictures, steps, tokens and credits side by side.
- Libraries: see below.
- One switch turns all skills off.
- Our own guides, jobs and styles appear here from the start. They stay in the code and only changes are saved,
  so nothing in the live database has to be converted, and "Restore original" always works.

## Libraries

Checked on GitHub on 2026-12-25:

| Library | Licence | Use for us |
| --- | --- | --- |
| heygen-com/hyperframes | Apache 2.0 | Best fit: continuous motion, cuts, captions, cursor demos |
| etleba/skills-for-motion | MIT | 24 skills: timing, text, logos, data, editing, sound, colour. New and little known, so review with care |
| greensock/gsap-skills | MIT | Code for websites. Only its ideas on timing are useful |
| frankxai/awesome-motion-design-agent-skills | CC0 | A few short directing skills |
| remotion-dev/skills | no licence file found | Not used, unless Remotion allows it |

They can't be used as they are. They are written for programmers (code, scripts, other apps' commands) and are
long: the ones looked at are 6 to 80 KB, about 1,500 to 20,000 tokens, which would cost more, not less. So "Install" does this:

1. fetches the text of one skill at a fixed version. Scripts and programs are never downloaded or run;
2. "Adapt to Framity": Gemini turns it into a short skill for our tools. It happens once, on an admin's click,
   and the cost is shown;
3. it is a draft next to the original. Nothing reaches users until an admin publishes it;
4. source, author, licence and version are kept and shown, as MIT and Apache 2.0 ask for.

Also: paste a GitHub address, or upload a SKILL.md (the open Agent Skills format). No licence found = a warning,
and it can't be published until an admin writes down the permission. "Update available" shows what changed and
never replaces anything by itself.

Safety: a skill is only advice. It can't give the Assistant a tool it doesn't have: no export, sharing, deleting
projects or code. The credit limits stay. Fetching works for GitHub only.

## Phases

1. **Missing tools.** use_brand_kit, storage files (search, add), reel templates (list, apply with the user's
   words), ai_video for the Assistant. For the Assistant and connected apps. Only the user's own files.
2. **Skills on the server.** The table, picking by words in three languages, size limit, both Lune models, the AI
   Editor's planning, and get_guide, find_tools and the ready prompts of connected apps. Our own guides become skills.
3. **Admin page.** List, editor, versions, switch, "which skill is picked".
4. **Recipes.** One tool, use_skill, that does the ready-made steps as one undo. Every step is checked like an
   ordinary edit.
5. **Measuring.** Which skill each request used, tokens and credits; "Try it" with and without. A skill that costs
   more than it helps gets a warning.
6. **Libraries.** The table above in Admin, GitHub address and upload, Adapt, credits for the sources, updates.
7. **The first set, and checks.** 24 skills made for our app and tested on both models:
   - Social: hook in 2 seconds, talking reel, podcast clip, Hinglish captions, before and after, tips list
   - Shops: product offer, price drop, new arrival, menu, festival offer, WhatsApp status, brand kit look
   - Business: app demo, SaaS promo, testimonial, numbers and charts, event invitation
   - Craft: smooth motion, cuts on the beat, sound design, colour look, clean-up of speech, logo reveal

Phases 1 to 3 already work without the rest. Each phase is tested with test data, never the live database. The
AI tests of phases 5 to 7 use a little of the Google and Cueito balance.

## Not included

- Users making or sharing their own skills.
- Running programs from libraries.
- Teaching a model itself. Skills are text that goes along with a request.

## Status

All 7 phases are built (2026-12-25).

- Checks: `npm run check:skills` (new, also in CI), check:mcp, check:assistant, check:ai-editor, check:sharing, check:accounts, lint and the production build pass. The Admin page was tested in a browser with test data, on a computer and a phone size.
- Real Lune Lite, one run each, with / without the skill: festival offer 1 / 2 credits, price drop 1 / 3, hook 1 / 3.
- Not tested with the real model, because Google's monthly spending cap is reached: skills on Lune High, plans of the AI Editor with skills, "Adapt to Framity". They were tested with a stand-in.
- The pictures in "Try it" were not seen: the test server has no preview server.
- The four libraries come installed since 2026-12-26 (`lib/ai/skills/fromLibraries.js`): 62 originals, 44 of them in 31 skills written
  by hand for our tools, 18 left out with a reason (website code, their own programs). High 30, Lite 15, AI Editor 7, connected apps 31.
  They are in the code, so nothing is written to the database. Other libraries: an admin installs one, adapts it and publishes it.
- The library skills were checked for names, sizes and picking, but not yet tried with the real models.
