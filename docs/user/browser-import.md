# Import browser sessions

Import cookies from another browser into the desktop app's [preview browser](./browser.md) so you can reuse existing signed-in sessions.

## Import a profile

1. Close the source browser.
2. Open **Settings → Browser → Browser profiles → Add profile** and choose a browser under **Import from**.
3. Allow any OS keyring unlock prompt.

This is a one-time copy—later login changes stay separate, and some sites may still require signing in again.

## Platform notes

- **macOS (Safari)**: Requires temporary **Full Disk Access** (grant in System Settings, quit/reopen T3 Code if macOS requires it, then reopen the import wizard). You can revoke Full Disk Access afterward.
- **Windows**: Supports Firefox, Zen, and Helium profiles using standard encryption. Other Chromium browsers use app-bound encryption and cannot be imported.
- Partitioned cookies are skipped on all platforms. Administrators can disable cookie import via [managed policy](./managed-policy.md#other-capabilities).

## Saved passwords

In the desktop browser toolbar, open **Saved logins → Import password CSV**. Export from Aside’s
Passwords settings and choose that file locally. The CSV needs `url`, `username`, and `password`
columns; `name` is optional. Delete the plaintext export after importing.

Saved logins are encrypted using your computer’s system keychain and kept separate for each
browser profile. On the matching HTTPS website, choose **Fill** to use a login. Subdomains and
non-default ports must match exactly. Incognito profiles do not use the vault.

To let an agent sign in, enable **Allow agent sign-in** for that login, then ask it to sign in on
the matching page. The agent receives an outcome rather than the saved password. A submitted
form is not confirmation that sign-in succeeded. Finish MFA, passkeys, CAPTCHA, and unsupported
forms yourself. Page inspection and scripting are protected after filling until a full navigation;
if the site stays on the same page, finish signing in and reload before resuming the agent.

Turn off agent access or remove a login from **Saved logins** at any time. This does not sign out
an existing website session. Password imports are one-time copies, stay on this computer, and
are separate from cookie imports. Web and mobile clients do not manage this desktop vault.
