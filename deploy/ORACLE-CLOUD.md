# Put Surat Mandi Rates online on Oracle Cloud (Always Free)

You do steps 1–4 once, in the Oracle website and DuckDNS. Step 5 is one command from this PC.

## 1. Create the Oracle Cloud account
1. Sign up at https://signup.cloud.oracle.com. Pick your **home region** carefully (for example *India West (Mumbai)*);
   it cannot be changed later, and Always Free servers only run there.
2. A credit/debit card is asked for identity checks. Stay on **Always Free** resources and nothing is charged.

## 2. Create the server
Menu → **Compute → Instances → Create instance**:
- **Image:** Canonical **Ubuntu 24.04**.
- **Shape:** *Ampere* **VM.Standard.A1.Flex**, 1 OCPU and 6 GB memory (Always Free).
  If it says "out of capacity", try again later or use **VM.Standard.E2.1.Micro** (also free; the setup adds swap for its 1 GB).
- **Networking:** keep "Assign a public IPv4 address" ticked.
- **SSH keys:** choose *Generate a key pair for me* and **Save private key**. Move the file to
  `C:\Users\<you>\.ssh\oracle.key`.
- Create, then copy the instance's **Public IP address**.

Windows refuses a key file that other users can read. Fix its permissions once:

```powershell
icacls "$HOME\.ssh\oracle.key" /inheritance:r /grant:r "$($env:USERNAME):R"
```

## 3. Open the web ports in Oracle's network
Instance page → the **Subnet** link → **Security Lists** → *Default Security List* → **Add Ingress Rules**:
- Source CIDR `0.0.0.0/0`, IP protocol TCP, destination port `80`
- Add another the same with destination port `443`

(The server's own firewall is opened by the setup script.)

## 4. Get a free web address (needed for HTTPS)
1. Sign in at https://www.duckdns.org, add a sub-domain such as `suratmandi`, and put the server's public IP in *current ip*.
2. Your address is then `suratmandi.duckdns.org`.

## 5. Upload and start (from the project folder on this PC)

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\upload.ps1 -Server ubuntu@YOUR.IP -Key $HOME\.ssh\oracle.key -Setup -Domain suratmandi.duckdns.org -WithData -WithEnv
```

This installs Node.js 24, Caddy (automatic free HTTPS certificate) and a service that restarts the app after a crash
or reboot, copies your current database (no 15-minute re-import) and your `.env`. On the server, `.env` gets
`PORT=3000` and `TRUST_PROXY=1`, and a Windows `BACKUP_COPY_DIR` is removed. Open `https://suratmandi.duckdns.org`.

## Later

| Task | Command |
|---|---|
| Upload new code (keeps the server's data and `.env`) | `powershell -ExecutionPolicy Bypass -File .\deploy\upload.ps1 -Server ubuntu@YOUR.IP -Key $HOME\.ssh\oracle.key` |
| Copy the server's backup to this PC (do it weekly) | `powershell -ExecutionPolicy Bypass -File .\deploy\download-backup.ps1 -Server ubuntu@YOUR.IP -Key $HOME\.ssh\oracle.key` |
| See the app's log | `ssh -i $HOME\.ssh\oracle.key ubuntu@YOUR.IP "sudo journalctl -u surat-mandi -n 100 --no-pager"` |
| Restart the app | `ssh -i $HOME\.ssh\oracle.key ubuntu@YOUR.IP "sudo systemctl restart surat-mandi"` |
| Change a setting (API key, admin password) | `ssh -t -i $HOME\.ssh\oracle.key ubuntu@YOUR.IP "sudo nano /opt/surat-mandi/.env"`, then restart |

**Do not use `-WithData` again once prices are added on the website:** it replaces the server's database with this PC's
(the old one is kept as `data/mandi.db.before-upload-*` on the server).

**Keep one copy of the app running.** If the server is live, stop running `npm start` on this PC against the same
data, or the two will differ. Add retail prices on the website.

**Idle servers:** Oracle can reclaim Always Free servers that stay almost idle for a week. If that worries you,
upgrading the account to *Pay As You Go* stops it; Always Free resources stay free. Keep weekly downloads either way.
