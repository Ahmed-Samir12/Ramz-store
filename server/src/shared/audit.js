export function recordAudit(db, { actorId, action, targetType = 'employee', targetId }) {
  return db.auditLog.create({
    data: { actorId, action, targetType, targetId: String(targetId) },
  });
}
