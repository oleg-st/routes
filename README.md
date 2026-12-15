# Fellowship Route Planner

Dungeon route planner for Fellowship.

[https://olegfellow.dev](https://olegfellow.dev)

![Empyrean Sands route with pulls and route statistics](docs/screenshot.webp)

- Maps and dungeon data sourced directly from the game.
- Route Together: plan routes with your team in real time.
- Import routes from Fellowship Logs reports.
- View pack efficiency, total route HP, patrol paths, and completion percentage.
- Routes are stored locally in your browser and can be exported or shared via links.

The planner keeps a working draft so you can resume after reloading the page. **Save** updates your **Routes** library. When switching away from an edited route, choose **Don't Save** to discard the changes or **Cancel** to keep editing. In **Route Together**, each participant chooses independently whether to keep the previous route in their library.

Run locally (requires Node.js and npm):

```sh
npm ci
npm run dev
```

Open [localhost:4173](http://localhost:4173/).
