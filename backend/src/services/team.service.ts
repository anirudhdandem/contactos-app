import { query } from '../config/database';
import { ForbiddenError, NotFoundError } from '../utils/errors';

export async function listTeamMembers(teamId: string) {
  const result = await query(
    'SELECT * FROM team_members WHERE team_id = $1 ORDER BY created_at DESC',
    [teamId]
  );
  return result.rows;
}

export async function addTeamMember(
  teamId: string,
  name: string,
  role: string,
  email?: string
) {
  const result = await query(
    `INSERT INTO team_members (team_id, name, role, email)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [teamId, name, role, email || null]
  );
  return result.rows[0];
}

export async function removeTeamMember(memberId: string, teamId: string) {
  const result = await query(
    'SELECT id FROM team_members WHERE id = $1 AND team_id = $2',
    [memberId, teamId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Team member not found');
  await query('DELETE FROM team_members WHERE id = $1', [memberId]);
}

export async function updateTeamMember(
  memberId: string,
  teamId: string,
  updates: { name?: string; role?: string; email?: string }
) {
  const ownerCheck = await query(
    'SELECT id FROM team_members WHERE id = $1 AND team_id = $2',
    [memberId, teamId]
  );
  if (ownerCheck.rows.length === 0) throw new ForbiddenError();

  const fields: string[] = [];
  const params: any[] = [];
  if (updates.name !== undefined) {
    params.push(updates.name);
    fields.push(`name = $${params.length}`);
  }
  if (updates.role !== undefined) {
    params.push(updates.role);
    fields.push(`role = $${params.length}`);
  }
  if (updates.email !== undefined) {
    params.push(updates.email);
    fields.push(`email = $${params.length}`);
  }
  if (fields.length === 0) return;

  params.push(memberId);
  await query(
    `UPDATE team_members SET ${fields.join(', ')} WHERE id = $${params.length}`,
    params
  );
}
