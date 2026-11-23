# IPL 2027 Mega Auction 🏏

Run an IPL franchise from the auction table to the trophy. Bid against nine AI franchises in a full mega auction, pick your XI and Impact Player, then play the season ball by ball. When it's over, trade in the off-season and carry your squad into the next year.

**[Play it live](https://auction-ochre-xi.vercel.app)**, or download the repo and open `index.html`. No install, no server, and it works offline.

## Features

**Mega auction**
- 259 real players in the official set order (marquee, then capped and uncapped batters, all-rounders, keepers, pacers and spinners), with base prices from ₹2 Cr down to ₹30 L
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
- Off-season trade window with player swaps, all-cash deals, offers from AI teams and AI-to-AI trades
- Carry your squad into IPL 2028, 2029 and beyond

Works on desktop and phones.

## How to play
1. Pick a franchise.
2. Browse the player pool and shortlist your targets.
3. Bid with the buttons or the keyboard (`Space` bid, `S` pass, `J` +₹1 Cr, `P` pause). If you run out of money, skip straight to the matches.
4. Pick your XI and Impact Player, check the forecast, and start the season.
5. Watch or sim your matches, borrow a player in the loan window, and chase the title.
6. After the Final, open the trade window and build for next year.

## Under the hood
- Plain HTML, CSS and JavaScript: no framework, no dependencies, no build step.
- AI bidders value each player against their purse, squad needs and overseas slots, with distinct personas and some randomness, so no two auctions play out the same.
- A ball-by-ball match engine that models the powerplay, middle and death overs, pitch conditions and dew, calibrated against IPL 2024–25 scoring.
- Monte-Carlo season simulations power the forecast.
- Hosted as a static site on Vercel with a strict Content Security Policy.

## Project structure
| File | What it does |
| --- | --- |
| `index.html` | Page shell |
| `css/style.css` | Styles, including the phone layout |
| `js/data.js` | Players, teams and auction sets |
| `js/auction.js` | Auction flow, AI bidding and Right to Match |
| `js/engine.js` | Match engine, XI selection, Impact Player, batting order and bowling plans |
| `js/season.js` | Fixtures, points table, playoffs, stats, loans and the forecast |
| `js/trade.js` | Trade window and AI deal-making |
| `js/app.js` | User interface |
| `vercel.json` | Security headers for the hosted site |

## Customising
Player ratings live in `js/data.js`. Edit a player's `bat`, `pow`, `bowl`, `eco` or tags to change how he plays.

## Disclaimer
Unofficial fan project, not affiliated with the IPL or BCCI. Player ratings are the game's own estimates.
