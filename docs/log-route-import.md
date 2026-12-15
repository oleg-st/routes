# Route import

Use **Import from log** to select a completed run and prepare a route. The importer matches recorded enemies to current placements, accounts for supported summons and replacements, and reconstructs supported route actions. Imported routes require a compatible game build.

In **Route Together**, only the room creator can open a saved route, paste a route string or link, or import a log. After signing in to Fellowship Logs, the creator returns to the same room. While the creator reviews a log privately, other players can still edit the current route. Cancelling returns to their latest edits.

If the current route has unsaved changes when the import is ready, choose **Save** to keep those changes in **Routes**, **Don't Save** to leave your library unchanged, or **Cancel** to return to the current route. In a room, the creator makes this choice before switching everyone to the imported route. Other players and spectators can then decide whether to save the previous route in their own browsers. The room continues syncing while they decide.

When several routes fit, choose a pack for each unresolved pull. A green card marked **suggested by positions** means the whole pack was first seen near its spawns or patrol paths within one second. **Suggested by composition** marks a choice shared by all routes that fit those positions, which can include ending the pull. You can choose any card. Suggestions update after each choice and when you go **Back**.

Recoverable omissions are shown together for explicit acceptance. Missing positions, ambiguous floors, incomplete events and unsupported identities can prevent an exact reconstruction. Cancelling discards the prepared import.

Priority targets are selected manually in the enemy context menu. Manual flags are saved, synchronized and exported with the route.

Implementation lives in `log-import/`. Run the relevant import tests after changing matching, summon classification, route actions or recovery behavior.
