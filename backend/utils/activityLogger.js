// Activity logging disabled - table removed from schema
function logActivity(userId, action, resourceType = null, resourceId = null, details = null) {
  // No-op: activity_logs table not in use
}

module.exports = logActivity;

