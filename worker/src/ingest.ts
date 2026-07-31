import { Pool } from "pg";

const TARGET_DATE = "2026-07-29";
const SEEDED_TEAM_IDS = new Set([143, 144, 147, 115, 119]);

const pool = new Pool({
  host: "localhost",
  port: 5432,
  database: "mlb_stats",
  user: "mlb_stats",
  password: "localdev",
});

interface ScheduleGame {
  gamePk: number;
  officialDate: string;
  status: { detailedState: string };
  teams: {
    away: { team: { id: number }; score?: number };
    home: { team: { id: number }; score?: number };
  };
}

interface BoxscorePlayer {
  person: { id: number };
  stats: {
    batting?: Record<string, unknown>;
    pitching?: Record<string, unknown>;
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  return res.json() as Promise<T>;
}

function num(stats: Record<string, unknown>, key: string): number {
  const value = stats[key];
  return typeof value === "number" ? value : 0;
}

async function main() {
  const seededPlayerIds = new Set(
    (await pool.query<{ id: number }>("SELECT id FROM players")).rows.map((r) => r.id),
  );
  console.log(`Loaded ${seededPlayerIds.size} seeded player ids`);

  const schedule = await fetchJson<{ dates: { games: ScheduleGame[] }[] }>(
    `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${TARGET_DATE}`,
  );
  const allGames = schedule.dates[0]?.games ?? [];
  const relevantGames = allGames.filter(
    (g) => SEEDED_TEAM_IDS.has(g.teams.home.team.id) || SEEDED_TEAM_IDS.has(g.teams.away.team.id),
  );
  console.log(`${allGames.length} total games on ${TARGET_DATE}, ${relevantGames.length} involve a seeded team`);

  let hittingRows = 0;
  let pitchingRows = 0;

  for (const game of relevantGames) {
    await pool.query(
      `INSERT INTO games (game_pk, official_date, home_team_id, away_team_id, home_score, away_score, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (game_pk) DO NOTHING`,
      [
        game.gamePk,
        game.officialDate,
        game.teams.home.team.id,
        game.teams.away.team.id,
        game.teams.home.score ?? null,
        game.teams.away.score ?? null,
        game.status.detailedState,
      ],
    );

    const boxscore = await fetchJson<{ teams: { home: { players: Record<string, BoxscorePlayer> }; away: { players: Record<string, BoxscorePlayer> } } }>(
      `https://statsapi.mlb.com/api/v1/game/${game.gamePk}/boxscore`,
    );

    const allPlayers = [
      ...Object.values(boxscore.teams.home.players),
      ...Object.values(boxscore.teams.away.players),
    ];

    for (const player of allPlayers) {
      if (!seededPlayerIds.has(player.person.id)) continue;

      const batting = player.stats.batting;
      if (batting && Object.keys(batting).length > 0) {
        await pool.query(
          `INSERT INTO player_hitting_stats
             (player_id, game_pk, plate_appearances, at_bats, hits, runs, doubles, triples,
              home_runs, rbi, walks, strikeouts, stolen_bases, caught_stealing, hit_by_pitch, total_bases)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (player_id, game_pk) DO NOTHING`,
          [
            player.person.id,
            game.gamePk,
            num(batting, "plateAppearances"),
            num(batting, "atBats"),
            num(batting, "hits"),
            num(batting, "runs"),
            num(batting, "doubles"),
            num(batting, "triples"),
            num(batting, "homeRuns"),
            num(batting, "rbi"),
            num(batting, "baseOnBalls"),
            num(batting, "strikeOuts"),
            num(batting, "stolenBases"),
            num(batting, "caughtStealing"),
            num(batting, "hitByPitch"),
            num(batting, "totalBases"),
          ],
        );
        hittingRows++;
      }

      const pitching = player.stats.pitching;
      if (pitching && Object.keys(pitching).length > 0) {
        await pool.query(
          `INSERT INTO player_pitching_stats
             (player_id, game_pk, outs_recorded, hits_allowed, runs_allowed, earned_runs, walks,
              strikeouts, home_runs_allowed, wins, losses, saves, holds, blown_saves, batters_faced, pitches_thrown)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
           ON CONFLICT (player_id, game_pk) DO NOTHING`,
          [
            player.person.id,
            game.gamePk,
            num(pitching, "outs"),
            num(pitching, "hits"),
            num(pitching, "runs"),
            num(pitching, "earnedRuns"),
            num(pitching, "baseOnBalls"),
            num(pitching, "strikeOuts"),
            num(pitching, "homeRuns"),
            num(pitching, "wins"),
            num(pitching, "losses"),
            num(pitching, "saves"),
            num(pitching, "holds"),
            num(pitching, "blownSaves"),
            num(pitching, "battersFaced"),
            num(pitching, "pitchesThrown"),
          ],
        );
        pitchingRows++;
      }
    }
  }

  console.log(`Inserted/updated ${relevantGames.length} games, ${hittingRows} hitting lines, ${pitchingRows} pitching lines`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
