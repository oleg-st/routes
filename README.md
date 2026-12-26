# Fellowship Route Planner

Dungeon route planner for Fellowship.

[https://olegfellow.dev](https://olegfellow.dev)

![Empyrean Sands route with pulls and route statistics](docs/screenshot.webp)

- Maps and dungeon data sourced directly from the game.
- Route Together: plan routes with your team in real time.
- Import routes from Fellowship Logs reports.
- View pack efficiency, total route HP, patrol paths, and completion percentage.
- Routes are stored locally in your browser and can be exported or shared via links.

The dungeon picker keeps a separate draft for each dungeon, both solo and in **Route Together**. Switch back to continue editing, even after reloading the page. Your **Routes** library only changes when you choose **Save**.

Open **Routes** to browse saved routes by dungeon. The current dungeon appears first. Search by route name, dungeon name, or both. To switch between saved routes for the current dungeon, use the arrow next to the route name.

When you open, import or create another route, the planner asks before replacing an edited draft. **Don't Save** discards the edits and keeps the last saved version. **Cancel** stops the switch. In **Route Together**, the creator decides before switching and each other participant can then save a copy in their own browser.

Run locally (requires Node.js and npm):

```sh
npm ci
npm run dev
```

Open [localhost:4173](http://localhost:4173/).
