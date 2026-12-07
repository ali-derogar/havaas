import {GAMES, GAME_MAP} from '../src/config.js';
import {performanceOf} from '../src/core/reports.js';
import {t as uiText} from '../src/i18n.js';
import {guardRevision, managedTransaction} from './management.js';
import {requireValue as check} from './security.js';

const fields = 'game_id AS "gameId", minimum_accuracy AS "minimumAccuracy", minimum_recall AS "minimumRecall", revision';
const validPercentage = value => Number.isInteger(value) && value >= 1 && value <= 100;

export async function readPromotionCriteria(db, gameId) {
  const {rows:[criteria]} = await db.query(`SELECT ${fields} FROM game_promotion_criteria WHERE game_id=$1`, [gameId]);
  return criteria;
}

export function registerPromotionCriteria(app, pool, role) {
  const path = '/api/admin/promotion-criteria';
  app.get(path, async (req, res) => {
    role(req, ['admin']);
    const {rows} = await pool.query(`SELECT ${fields} FROM game_promotion_criteria`);
    res.json({criteria: GAMES.map(game=>rows.find(row=>row.gameId===game.id))});
  });
  app.patch(path+'/:gameId', async (req, res) => {
    role(req, ['admin']);
    const {gameId} = req.params;
    const {minimumAccuracy, minimumRecall, expectedRevision} = req.body;
    check(Object.hasOwn(GAME_MAP,gameId),uiText('بازی معتبر نیست.'));
    check(validPercentage(minimumAccuracy)&&validPercentage(minimumRecall),uiText('هر درصد را به‌صورت عدد صحیح بین ۱ تا ۱۰۰ وارد کنید.'));
    const criteria = await managedTransaction(pool,req,async db => {
      const current = await readPromotionCriteria(db,gameId);
      guardRevision(expectedRevision,current.revision,current);
      if(current.minimumAccuracy===minimumAccuracy && current.minimumRecall===minimumRecall)return current;
      const {rows:[updated]} = await db.query(`UPDATE game_promotion_criteria SET minimum_accuracy=$2, minimum_recall=$3, revision=revision+1 WHERE game_id=$1 RETURNING ${fields}`,
        [gameId,minimumAccuracy,minimumRecall]);
      const changed = ['minimumAccuracy','minimumRecall'].filter(field=>current[field]!==updated[field]);
      await db.query("INSERT INTO audit_events(actor_id,action,changed_fields,metadata) VALUES($1,'game_promotion_criteria.updated',$2,$3)",
        [req.user.id,JSON.stringify(changed),{gameId}]);
      return updated;
    });
    res.json({criteria});
  });
}

export async function promoteLevel(db, run, result, userId) {
  const {settings,kind,child_id,difficulty_revision} = run;
  const {gameId,variant,protocolVersion,promotionCriteria} = settings;
  const from = result.level;
  const to = from==='easy'?'medium':from==='medium'?'hard':null;
  if(kind!=='training'||!promotionCriteria||!result.completed||!to)return null;
  const {count} = performanceOf(result);
  if(!count||!result.maxScore||
    result.correctResponses*100 < promotionCriteria.minimumAccuracy*count ||
    result.hits*100 < promotionCriteria.minimumRecall*result.maxScore)return null;

  await db.query("SELECT set_config('havaas.actor_id',$1,true)", [userId]);
  const {rowCount} = await db.query(`UPDATE difficulty SET level=$1,revision=revision+1,updated_at=now()
    WHERE child_id=$2 AND game_id=$3 AND variant=$4 AND protocol=$5 AND revision=$6 AND level=$7
      AND mode='progressive' AND training_profile_id IS NULL
      AND EXISTS (SELECT 1 FROM children WHERE id=$2 AND owner_user_id=$8)`,
  [to,child_id,gameId,variant,protocolVersion,difficulty_revision,from,userId]);
  return rowCount ? {from,to} : null;
}
