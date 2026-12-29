// Auth Admin is server-only. Do not assume that a user is on page one.
async function findUser(directory, email) {
  for (let page = 1; ; page++) {
    const { data, error } = await directory.listUsers({ page, perPage: 200 });
    if (error) throw new Error('Unable to read the authentication directory.');
    const user = data.users.find((u) => u.email?.toLowerCase() === email);
    if (user || data.users.length < 200) return user;
  }
}

async function ensureUser(directory, email) {
  const existing = await findUser(directory, email);
  if (existing) return existing;
  const { data, error } = await directory.createUser({ email, email_confirm: true });
  if (!error) return data.user;
  const concurrent = await findUser(directory, email);
  if (concurrent) return concurrent;
  throw new Error('Unable to prepare the email account.');
}

module.exports = { findUser, ensureUser };
