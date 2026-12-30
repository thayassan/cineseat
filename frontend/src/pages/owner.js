const assignRoles = ['counter', 'manager', 'owner'];
staffPages['/admin/staff'] = (root, { items }, access, reload) => {
  root.innerHTML =
    notice(
      'Grant access to an email address, then ask the staff member to use Set or reset password at /admin/login. Owners can also use Google.',
    ) +
    editor(
      '',
      `<div class="desk-fields">${field('email', 'Staff email', '', 'required type="email" maxlength="254"')}${selectField('role', 'Role', assignRoles)}</div>`,
      'Grant access',
      'invite',
    ) +
    '<h2>Staff directory</h2>' +
    cards(
      items,
      (m) => {
        const mine = m.id === access.user_id;
        return (
          `<strong>${esc(m.email)}${mine ? ' · You' : ''}</strong><p>${esc(m.role)} · ${m.suspended ? 'Suspended' : 'Active'}</p>` +
          (mine
            ? notice('Another owner can change your access.')
            : m.suspended
              ? notice('Resume access in Security before changing this role.')
              : editor(
                  m.id,
                  selectField('role', 'Role', assignRoles, m.role),
                  'Change role',
                  'change',
                ) +
                deskAction(
                  m.id,
                  'remove',
                  'Remove access',
                  'Revoke staff access for this cinema? The account and bookings will be retained.',
                ))
        );
      },
      'No staff members.',
    );
  onSubmit(root, 'form', async (values, form) => {
    const { id, action, confirm: question } = form.dataset;
    if (
      !confirm(
        question ||
          (action === 'invite'
            ? `Give ${values.email} ${values.role} access to this cinema?`
            : `Change this staff member’s role to ${values.role}?`),
      )
    )
      return '';
    const r = await adminApi('staff', { ...values, action, ...(id ? { id } : {}) });
    if (r.error) return r.error;
    reload(
      action === 'invite'
        ? 'Access granted. Ask the staff member to set their password at /admin/login.'
        : 'Staff access updated.',
    );
  });
};
staffPages['/admin/settings'] = (root, o, access, reload) => {
  root.innerHTML = staffForm(
    'settings',
    field('name', 'Public cinema name', o.name, 'required maxlength="80"') +
      selectField(
        'default_language',
        'Preferred cinema language',
        [
          ['en', 'English'],
          ['si', 'Sinhala'],
          ['ta', 'Tamil'],
        ],
        o.default_language,
      ) +
      notice(
        'The language preference is saved for this cinema. The staff console uses English. Booking currency is LKR and times use Asia/Colombo.',
      ),
    'Save settings',
  );
  saveIdentity(root, o, 'settings', reload);
};
function saveIdentity(root, o, resource, reload) {
  onSubmit(root, 'form', async (values) => {
    const r = await adminApi(resource, values);
    if (r.error) return r.error;
    applyBrand({ ...o, ...values });
    reload('Changes saved.');
  });
}
staffPages['/admin/branding'] = (root, o, access, reload) => {
  root.innerHTML = staffForm(
    'branding',
    `<div class="desk-fields">
 ${field('primary_color', 'Accent colour', o.primary_color, 'type="color" required')}
 ${field('secondary_color', 'Background colour', o.secondary_color, 'type="color" required')}</div>` +
      field(
        'logo_url',
        'Local logo path (optional)',
        o.logo_url || '',
        'pattern="/logos/[A-Za-z0-9_\\-]+\\.(png|jpg|webp)" placeholder="/logos/cinema.png"',
      ) +
      notice('Use a PNG, JPG or WebP file in frontend/public/logos. Leave empty for text only.') +
      `<article class="brand-preview"><h3>${esc(o.name)}</h3><strong>Book tickets</strong></article>`,
    'Save branding',
  );
  const form = root.querySelector('form'),
    sample = root.querySelector('.brand-preview');
  form.oninput = () => {
    sample.style.background = form.elements.secondary_color.value;
    sample.style.color = form.elements.primary_color.value;
  };
  form.oninput();
  saveIdentity(root, o, 'branding', reload);
};
staffPages['/admin/security'] = (root, { items }, access, reload) => {
  const others = items.filter((m) => m.role !== 'owner');
  root.innerHTML =
    metrics([
      ['Active owners', items.length - others.length],
      ['Suspended', others.filter((m) => m.suspended).length],
    ]) +
    notice(
      'Managers and owners must verify an authenticator app. Staff sessions lock after 30 minutes of inactivity. Suspending access blocks staff requests for this cinema and preserves bookings.',
    ) +
    '<a href="/admin/audit-logs">Review staff sign-ins in audit logs</a><h2>Staff access</h2>' +
    cards(
      others,
      (m) =>
        `<strong>${esc(m.email)}</strong><p>${esc(m.role)} · ${m.suspended ? 'Suspended' : 'Active'}</p>` +
        (m.suspended
          ? deskAction(m.id, 'resume', 'Resume access', 'Restore staff access to this cinema?')
          : deskAction(
              m.id,
              'suspend',
              'Suspend access',
              'Suspend this staff member’s access immediately?',
            )),
      'No managers or counter staff to review.',
    );
  wireChanges(root, 'security', reload);
  const requests = document.createElement('section');
  root.append(requests);
  adminApi('closures').then((r) => {
    requests.innerHTML =
      '<h3>Account deletion requests</h3>' +
      (r.error
        ? esc(r.error)
        : r.items
            ?.map(
              (item) =>
                `<p>${esc(item.email)} · ${esc(item.requested.slice(0, 10))} · ${item.active ? 'Active tickets' : 'Review identity, staff access and booking history before processing'}</p>`,
            )
            .join('') || 'No pending requests.');
  });
};
staffPages['/admin/data-export'] = (root, counts) => {
  const datasets = [
    ['bookings', 'Bookings'],
    ['shows', 'Screenings'],
    ['events', 'Audit events'],
  ];
  root.innerHTML =
    notice(
      'Download a JSON file for this cinema. Booking exports omit emails, names, phone numbers and ticket codes. Each download request is logged.',
    ) +
    cards(
      datasets,
      ([dataset, label]) =>
        `<strong>${label}</strong><p>${counts[dataset]} records</p>${counts[dataset] ? staffForm(dataset, '', 'Download ' + label.toLowerCase()) : notice('No records to export.')}`,
      'No data yet.',
    );
  onSubmit(root, 'form', async (_, form) => {
    const dataset = form.id;
    const r = await adminApi('data-export', { dataset });
    if (r.error) return r.error;
    if (!r.items.length) return 'No records to export.';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(r.items, null, 2)], { type: 'application/json' }),
    );
    a.download = 'cineseat-' + dataset + '-' + C.today() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    return 'Download requested.';
  });
};
