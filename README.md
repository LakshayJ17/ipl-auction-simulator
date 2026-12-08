# IPL 2027 Auction 🏏

Run an IPL franchise from the auction table to the trophy. Bid against nine AI franchises, pick your XI and Impact Player, then play the season ball by ball. When it's over, trade in the off-season and carry your squad into the next year.

Two ways to play:
- **Real IPL:** start from every club's actual 2027 retentions and purse, bid in the 2027 mini-auction, then follow the IPL calendar: a mega auction with retentions in 2028, mini-auctions in 2029 and 2030, and so on.
- **Fantasy mega auction:** starts with no retentions. All 262 players go into one auction with ₹120 Cr each. After that it has its own IPL-style cycle: mini-auctions in 2028 and 2029 (keep who you want, release the rest), then a mega auction with retentions, pay-cut talks and RTM cards in 2030, and every three years after.

**[Play it live](https://ipl-auction-hq.vercel.app)**. After your first visit it works offline, your progress is saved as you play, and you can install it on your phone or computer like an app. Or download the repo and open `index.html`: no server needed.

## Features

**Real IPL mode**
- Every club's real IPL 2027 squad, salaries and purse, from the retentions announced in November 2026, with the trades of the 2026–27 window (Pant to DC, Hardik to PBKS and more)
- The 2027 mini-auction uses the official auction list: all 282 players in the official 39 sets and order (from Capped Batters 1), each at his registered base price. There's no RTM, and an overseas player's fee is capped at ₹18 Cr: the club pays the full bid and the rest goes to the BCCI.
- In 2028 every club retains up to 6 players at the fixed prices (₹18, 14, 11, 18, 14 Cr; ₹4 Cr uncapped), and RTM cards return for the mega auction. In mini-auction years clubs release players, and the purse is the cap minus the salaries they keep.
- You choose your own retentions and releases. The AI clubs decide theirs by the same rules.
- Retention pay works as it did in 2025: a star can ask for more than his slot's price, you can ask any player you keep to take a pay cut (some say yes, some say no), and the purse loses whichever is higher, the slot prices or the salaries added up. A pay cut is his salary from then on, which leaves more room in the mini-auction years. AI clubs negotiate too.

**Mega auction**
- 262 real players in the official set order (marquee, then capped and uncapped batters, all-rounders, keepers, pacers and spinners), with base prices from ₹2 Cr down to ₹30 L
- ₹120 Cr purse, squads of 18–25 with at most 8 overseas, and 6 Right to Match cards under the 2025 rule, including the final raise
- Nine AI franchises, each with its own bidding style, squad needs and purse strategy: stars spark bidding wars, squad fillers can go unsold
- Accelerated round, a live hammer countdown, custom bids, and the option to sim a set or the whole auction with an AI manager bidding for you

**Squad and tactics**
- Pick your XI, captain and Impact Player. The impact swap adapts to the toss.
- Set your batting order and an over-by-over bowling plan, or leave it to your captain
- A 200-season forecast grades your squad before a ball is bowled

**Season**
- 70 league matches in the two-group format, then Qualifier 1, Eliminator, Qualifier 2 and the Final
- Watch matches ball by ball in the match centre (live scorecard, win probability, Manhattan chart, commentary) or sim them
- Form, injuries, Super Overs, Player of the Match, Orange and Purple Caps, and net run rate
- A mid-season loan window that follows the IPL's playing conditions

**Beyond one season**
- Off-season trade window with player swaps and all-cash deals. AI clubs judge deals on their XI, squad depth and their own taste in players, explain a refusal ("they'd want a keeper back") and make counter-offers.
- Ask any club what they'd want for a player, or what they'd give for one of yours. AI clubs bring you offers that improve your XI, and trade among themselves.
- Your scout searches every club for deals that would make your XI better without overpaying, then does the deal or loads it for you to tweak. It works in both modes.
- Carry your squad into IPL 2028, 2029 and beyond

**Look and feel**
- A floodlit stadium at night behind every screen, with sweeping light beams and a crowd in the stands
- Each player card flips in under a spotlight, the leading club raises its paddle, and SOLD slams down with a shake and confetti (bigger when the player is yours, gold for a record)
- A drawn gavel-and-ball on the home screen, a trophy and fireworks when you win the title
- Quiet auction sounds: a soft pluck when you bid, and a gavel tap with a short chime when a lot is sold (brighter when he's yours). Other clubs' bids make no sound. Made on the fly with the Web Audio API, so nothing extra to download. Mute with 🔊 in the top bar (on every screen) or the M key.
- All animation switches off if your device is set to reduce motion

Works on desktop and phones, online or offline. Your game saves itself as you play: close the tab or the app, and next time choose **Continue** or start a new game. Real IPL and Fantasy each keep their own game, so you can play both side by side; starting a new one never touches the other. 🏠 in the top bar (or your browser's back button) takes you home at any point with the game saved, and ← Back on the pool screen of a brand-new game takes you back to the team picker.

## Install and play offline
Open the live site once while online and the game is saved on your device. After that it opens without internet.

To add it to your home screen or desktop:
- **Android, or Chrome and Edge on a computer:** choose **Install app** in the browser menu, or click the install icon in the address bar.
- **iPhone and iPad:** in Safari, tap **Share**, then **Add to Home Screen**.

When a new version is released, it downloads in the background and loads the next time you open the game.

## How to play
1. Choose **Real IPL** or **Fantasy mega auction**, and pick a franchise.
2. Check your squad and purse going in, browse the player pool and shortlist your targets.
3. Bid with the buttons or the keyboard (`Space` bid, `Tab`, `Enter` or `S` pass, `J` +₹1 Cr, `P` pause). If you run out of money, skip straight to the matches.
4. Pick your XI and Impact Player, check the forecast, and start the season.
5. Watch or sim your matches, borrow a player in the loan window, and chase the title.
6. After the Final, open the trade window (ask your scout for deals) and build for next year. In Real IPL mode, you then make your retentions or releases before the next auction. As in the real IPL, there's no trade window before a mega auction, so after IPL 2027 you go straight to your 2028 retentions.

## Under the hood
- Plain HTML, CSS and JavaScript: no framework, no dependencies, no build step.
- AI bidders value each player against their purse, squad needs and overseas slots, with distinct personas. Every auction each club also has its own mood (bolder or more cautious than usual, a role it's keen on, a few players it badly wants), the room runs hot or cold from lot to lot, and a club that misses out on a player may panic-buy the next. Now and then the room goes quiet for a big name and he goes for a steal, or even unsold. So the same star can go cheap one year and break the record the next. Mini-auctions run hotter, because clubs have more money for each open place.
- A ball-by-ball match engine that models the powerplay, middle and death overs, pitch conditions and dew, calibrated against IPL 2024–25 scoring.
- Monte-Carlo season simulations power the forecast.
- An installable web app: a service worker keeps a full copy of the game for offline play and swaps in updates as one complete set, so the files never mix versions.
- Progress is saved in the browser's local storage. The save keeps shared objects shared, so a restored game plays out exactly like one that was never interrupted, and a full season fits in under 1 MB.
- Hosted as a static site on Vercel with a strict Content Security Policy. The hosted site counts visits with Vercel Web Analytics, which is anonymous and uses no cookies.

## Project structure
| File | What it does |
| --- | --- |
| `index.html` | Page shell |
| `css/style.css` | Styles and animations, including the phone layout |
| `js/data.js` | Players, teams and auction sets, plus the real salaries and 2027 retentions |
| `js/auction.js` | Auction flow, AI bidding and Right to Match |
| `js/engine.js` | Match engine, XI selection, Impact Player, batting order and bowling plans |
| `js/season.js` | Fixtures, points table, playoffs, stats, loans and the forecast |
| `js/trade.js` | Trade window and AI deal-making |
| `js/real.js` | Real IPL mode: the 2027 starting point, the auction calendar, retentions and releases |
| `js/save.js` | Saving and loading your game |
| `js/fx.js` | Confetti, fireworks, screen animations and the drawings |
| `js/sfx.js` | Auction sound effects (Web Audio) |
| `js/app.js` | User interface |
| `sw.js` | Service worker for offline play and updates |
| `manifest.webmanifest` | App name, colours and icons for installing |
| `icons/` | App icons, from the `icon.svg` source |
| `vercel.json` | Security headers for the hosted site |

## Customising
Player ratings live in `js/data.js`. Edit a player's `bat`, `pow`, `bowl`, `eco` or tags to change how he plays.

## Where the real data comes from
- **2027 squads, retained and released players, and purses:** the official retention lists published on iplt20.com in November 2026, cross-checked against news reports. In every club's figures, the purse plus the salaries plus any retention-slab charge comes to the ₹130 Cr cap. Marco Jansen retired from the IPL on 30 November, after Punjab Kings retained him, so he's out of their squad; PBKS keep the official ₹18.60 Cr purse until the BCCI rules on refunding his ₹7 Cr.
- **Salaries:** each player's 2026 contract (ESPNcricinfo, checked against Wikipedia), with the fees changed in the 2026–27 trades.
- **2027 auction pool:** the official IPL 2027 auction list (iplt20.com, 3 December 2026): 282 players, their sets, order and base prices. 225 of them weren't in a 2026 squad; their ratings are the game's estimates, from each player's standing, international caps, IPL matches and base price. These new players appear only in Real IPL mode.
- **Rules from 2028 onwards** hadn't been announced in November 2026. The game assumes the 2025–27 cycle's rules carry on, with a ₹130 Cr purse.

## Disclaimer
Unofficial fan project, not affiliated with the IPL or BCCI. Player ratings are the game's own estimates.
