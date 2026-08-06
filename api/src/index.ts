import express from "express";
import cors from "cors";
import { pool } from "./db.js";

const app = express();
app.use(cors());

app.get("/teams", async (_req, res) => {
  const result = await pool.query(
    "SELECT id, name, abbreviation, league, division FROM teams ORDER BY name",
  );
  res.json(result.rows);
});

app.get("/games", async (req, res) => {
  const date = req.query.date;
  if (typeof date !== "string") {
    res.status(400).json({ error: "date query param is required (YYYY-MM-DD)" });
    return;
  }

  const result = await pool.query(
    `SELECT g.game_pk, g.official_date, g.status,
            g.home_score, g.away_score,
            ht.abbreviation AS home_team, at.abbreviation AS away_team
     FROM games g
     JOIN teams ht ON ht.id = g.home_team_id
     JOIN teams at ON at.id = g.away_team_id
     WHERE g.official_date = $1
     ORDER BY g.game_pk`,
    [date],
  );
  res.json(result.rows);
});

app.get("/players/:id/stats", async (req, res) => {
  const playerId = Number(req.params.id);
  if (!Number.isInteger(playerId)) {
    res.status(400).json({ error: "player id must be an integer" });
    return;
  }

  const player = await pool.query(
    "SELECT id, full_name, position, team_id FROM players WHERE id = $1",
    [playerId],
  );
  if (player.rows.length === 0) {
    res.status(404).json({ error: "player not found" });
    return;
  }

  const hitting = await pool.query(
    `SELECT g.official_date, h.* FROM player_hitting_stats h
     JOIN games g ON g.game_pk = h.game_pk
     WHERE h.player_id = $1
     ORDER BY g.official_date`,
    [playerId],
  );

  const pitching = await pool.query(
    `SELECT g.official_date, p.* FROM player_pitching_stats p
     JOIN games g ON g.game_pk = p.game_pk
     WHERE p.player_id = $1
     ORDER BY g.official_date`,
    [playerId],
  );

  res.json({
    player: player.rows[0],
    hitting: hitting.rows,
    pitching: pitching.rows,
  });
});

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
