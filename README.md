# Party games: choose your game

The home page (`index.html`) lets you pick one of three games:

- **The Number Is Right** (`host.html`, `play.html`): people play on their phones. The game code box is on the home page. Details below.
- **The Price Is Right** (`tpir/`): groups guess item prices. Items, prices, pictures, groups and guesses are all set in **Host controls** (`tpir/control.html`, or ⚙ / **E** in the show). It's saved in the browser on the laptop you set it up on. Use **Export game file** / **Import game file** to move it. Scoring can be **Points** (closest guesses earn points, optional "no going over") or **Mean % error** (lowest average % off wins). Switch on the home page or in the host controls.
- **Barkada Feud** (`feud/`): Family Feud-style survey game. Here it plays the questions saved in `feud/data.json`, a copy of FamilyFeud.xlsx. To change the questions, edit the workbook and run the Barkada Feud server on the laptop, or regenerate `data.json` from it. Anyone with the link can read `data.json`, so the answers aren't secret.

# The Number Is Right

A barkada party game. Everyone guesses a number about a friend, and the closest guess **without going over** wins. The TV shows the game, and people join on their phones with a game code.

- **index.html**: the landing page (Join or Host)
- **host.html**: open on the laptop connected to the TV. It shows the game screen and the host controls.
- **play.html**: what people open on their phones (the QR code on the TV leads here)

## Put it on GitHub Pages (about 5 minutes, no coding)

1. Sign in at github.com and click **New repository**. Name it something like `number-is-right` and set it to **Public**. GitHub Pages is free for public repositories.
2. On the new repository page, click **uploading an existing file**. Drag in **everything inside this folder**: `index.html`, `host.html`, `play.html`, `.nojekyll`, `README.md`, and the `css` and `js` folders. Then click **Commit changes**.
   - Upload the folder's *contents*, not the folder itself, so that `index.html` sits at the top level.
3. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, and click **Save**.
4. After a minute or two the site is live at `https://<your-username>.github.io/number-is-right/`.

## On the night

1. On the laptop connected to the TV, open the site and click **Host on this device**. Press **F** for fullscreen.
2. The TV shows a **QR code and a 5-letter game code**. Everyone scans it or opens the site and types the code, then enters their name.
3. Open the host controls with **H** (or the ☰ button):
   - **Setup**: title, points, countdown, prize pool, and **who makes the rounds** (see below).
   - **Players**: who is connected. You can rename or remove people, or add someone who has no phone.
   - **Guesses**: type or fix anyone's guess (see *Someone got disconnected*).
4. Press **→ / Space** to move through the show, **←** to go back, **T** for the score sheet and **M** to mute.

Phones can send guesses while a round's question, claim or countdown is on screen. Guessing closes when you move to the reveal. The TV shows who has locked in ("4/7 locked in"), so you know when to move on.

## Two ways to make rounds

**Turn by turn** (each barkada member brings a round)
Everyone who joins gets a "Your round" form on their phone. They pick or write a question about themselves, enter their secret number (₱, time like `6:52`, or a count like "photos"), and can make it a **bluff round** or add a **picture** from their phone. They can do this in the lobby, or when the TV reaches their round ("It's your turn!"). Until they lock in, the TV shows "Waiting for Kat…". Their numbers are hidden in your panel unless you press 👁, so you can still play.

**Game master** (you make every round)
You write all the rounds in **Setup** and the phones are only for guessing. Use **Export game file** to prepare the rounds at home, then **Import game file** on the party laptop.

In both modes you can add a **Showcase finale** (only the top players bid) and a **Tiebreaker** (only played if people are tied for 1st).

## Someone got disconnected

- **They rejoin**: open the link again and type the **same name**. They get their spot, points and guesses back. If they switched phones, wait about 10 seconds first.
- **You type it for them**: in **H → Guesses**, choose the round (it follows the TV by default) and type their guess. You can fix guesses after the reveal too, and the scores update right away. 📱 means the guess came from their phone and ✍️ means you typed it.
- **No phone at all**: in **H → Players**, use **Add someone without a phone**, then type their guesses in the Guesses tab.

## Good to know

- **The host laptop is the game server.** Keep the host tab open and the laptop awake and plugged in. If the tab is refreshed or the browser restarts, the game comes back where it was (it's saved in that browser), and phones reconnect by themselves within a few seconds.
- **Use one host tab only.** A second host tab for the same game fights over the code.
- **Internet is needed.** Phones find the host through the free public PeerJS lobby server (`0.peerjs.com`), then talk to the laptop directly. Pictures and guesses never go to GitHub or any database.
- **Strict networks** (some office or hotel Wi-Fi) can block direct phone-to-laptop connections. If phones stay on "Connecting…", put the laptop on a phone hotspot, or have people use mobile data. If a few people still can't connect, type their guesses for them.
- **Start a fresh game** (Setup → bottom) gives a new code and clears players and guesses, but keeps your settings and rounds.

## Test it on one computer

Serve the folder with any static web server, for example `python -m http.server 8770` inside this folder. Open `http://localhost:8770/host.html`, then open the join link in other browser windows. Add `?local=1` to both the host and phone URLs (`host.html?local=1`) to test without the internet; in that mode the "phones" must be tabs in the same browser.
