// Where to go after login or a password change. `from` comes from the router state, which another page of OUR
// app set, but we still accept only paths inside /admin or exactly /me: never an arbitrary address (open-redirect
// habit).
export function landing(staff, from) {
  if (staff.mustChangePassword) return '/staff/change-password';
  if (typeof from === 'string' && !from.startsWith('//')) {
    if (from.startsWith('/admin') || from === '/me') return from;
  }
  return staff.role === 'ADMIN' ? '/admin' : '/staff';
}
