import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArenaFrame } from '../components/arena/ArenaFrame';
import './privacy.css';

// Bump when the policy text changes in a way users should notice.
const LAST_UPDATED = '24 December 2026';

const SECTIONS = [
  ['collect', 'What we collect'],
  ['arena', 'Whiparc Arena'],
  ['cli', 'The Whiparc CLI'],
  ['use', 'How we use data'],
  ['share', 'Who else handles your data'],
  ['retention', 'Retention, export and deletion'],
  ['security', 'Security'],
  ['rights', 'Your choices and rights'],
  ['children', 'Children'],
  ['changes', 'Changes to this policy'],
  ['contact', 'Contact'],
] as const;

function Section({ id, children }: { id: (typeof SECTIONS)[number][0]; children: ReactNode }) {
  const at = SECTIONS.findIndex(([key]) => key === id);
  return (
    <section id={id}>
      <h2>
        {at + 1}. {SECTIONS[at][1]}
      </h2>
      {children}
    </section>
  );
}

function C({ children }: { children: ReactNode }) {
  return <code>{children}</code>;
}

function Commands({ rows }: { rows: { command: string; sent: string }[] }) {
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Command</th>
          <th scope="col">What leaves your computer</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.command}>
            <td>
              <C>{row.command}</C>
            </td>
            <td>{row.sent}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const cliRows: { command: string; sent: string }[] = [
  { command: 'whiparc login', sent: 'The email and password you type, sent once to exchange for a session token. The password is not stored by the CLI.' },
  { command: 'whiparc projects', sent: 'Project names and identifiers needed to list, create or delete a workspace.' },
  { command: 'whiparc import', sent: 'The Terraform / YAML files you point it at, parsed locally and uploaded to the project you choose.' },
  { command: 'whiparc deploy', sent: 'A request to run the deployment pipeline for a project you can access.' },
  { command: 'whiparc sandbox', sent: 'Opt-in beta. Pairing and connection status for a local Sandbox Agent, via the hosted gateway.' },
  { command: 'whiparc config / logout / --version / --help', sent: 'Nothing. These run locally. logout clears the stored token.' },
];

const arenaRows: { command: string; sent: string }[] = [
  { command: 'whiparc arena login', sent: "This computer's name and operating system, so that you can recognise it when you approve the pairing on the website. The CLI receives a token that lasts 30 days and reaches only the CLI's Arena functions." },
  { command: 'whiparc, whiparc arena, top, daily, arena status', sent: 'When paired, the token, to fetch your points, progress, limits and the case list. The home screen and its animation are drawn on your computer.' },
  { command: 'whiparc open', sent: 'Nothing beyond the list request. It opens the case page in your own browser; the address names the case and carries no token.' },
  { command: 'whiparc arena play', sent: 'It downloads your saved design as Terraform and applies it in a sandbox on your computer. It then sends the Terraform state, a description of the sandbox resources created, to be graded. We keep the check results, not the state file.' },
  { command: 'whiparc arena connect', sent: "While it runs, this computer's name and operating system every few seconds, so the website knows it can take a Run. For a Run you press on the website it also sends progress, Terraform's output if you have the log panel open, error messages (which can contain file paths from your computer), and the Terraform state to be graded. The CLI only makes outgoing requests; nothing connects in to your computer." },
  { command: 'whiparc arena logout', sent: 'The token, to end that sign-in on our server. The saved copy on your computer is then deleted.' },
  { command: 'whiparc arena sandbox', sent: 'Nothing. It runs locally.' },
];

export default function PrivacyPage() {
  return (
    <ArenaFrame unit="RECORDS UNIT · PV-01" shortUnit="PV-01" meta={`UPDATED ${LAST_UPDATED.toUpperCase()}`}>
      <main className="pv">
        <nav className="pv-top" aria-label="Site">
          <Link href="/">Whiparc</Link>
          <Link href="/arena">Arena</Link>
          <Link href="/docs">Docs</Link>
          <Link href="/contact">Contact</Link>
        </nav>
        <span className="pv-kick">* Records department *</span>
        <h1>Privacy Policy</h1>
        <p className="pv-meta">Last updated {LAST_UPDATED}</p>
        <p>
          This policy explains what personal data Whiparc collects when you use the website at whiparc.com, the hosted
          service behind it (<C>api.whiparc.com</C> and <C>gateway.whiparc.com</C>), and the Whiparc command-line tool (CLI), why we
          collect it, who else handles it, and the controls you have. It does not cover self-hosted deployments: if you run
          Whiparc on your own infrastructure, your data stays there and is governed by whoever operates that instance.
        </p>

        <nav className="pv-index" aria-label="On this page">
          <ol>
            {SECTIONS.map(([id, title]) => (
              <li key={id}>
                <a href={`#${id}`}>{title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <Section id="collect">
          <p>We collect only what the product needs to work:</p>
          <ul>
            <li><strong>Account data.</strong> Your email address, display name, and a bcrypt hash of your password. If you sign in with Google or GitHub, we store the provider identity linked to your account, not your provider password.</li>
            <li><strong>Workspace content.</strong> Projects, canvases and their saved snapshots, custom nodes, templates you author or contribute, and the pipeline run history for your projects.</li>
            <li><strong>Cloud credentials you add.</strong> Credentials you give the credential vault so deployments can run. They are stored encrypted (AES-256-GCM) and used only to run your own deployments.</li>
            <li><strong>Teams.</strong> Team and project membership, invitations (including the invitee&apos;s email address), and join requests.</li>
            <li><strong>Activity.</strong> Dashboard activity events such as who changed or ran what in a project, visible to your team.</li>
            <li><strong>Billing.</strong> Subscription state and the identifiers that link your team to our payment provider. We do not receive or store your card number.</li>
            <li><strong>Things you send us.</strong> Messages submitted through the contact form, newsletter sign-ups, emails sent to us, and an avatar if you upload one.</li>
            <li><strong>Signed-in devices.</strong> For each sign-in, including the CLI, the program or browser it came from and when it was first and last used. You can see the list on your account page and sign any of them out.</li>
            <li><strong>Technical data.</strong> The IP address of a request is used to rate-limit sign-in and similar endpoints. Your browser keeps your signed-in session and interface preferences (such as your current team) in local storage.</li>
          </ul>
          <p>
            We do not use advertising trackers or third-party analytics scripts on the website, and we do not sell personal data.
          </p>
        </Section>

        <Section id="arena">
          <p>Playing Whiparc Arena adds the following to your account:</p>
          <ul>
            <li><strong>Your public handle.</strong> You appear in the Arena and on its leaderboard under a handle you pick. Arena pages do not show your name or email address.</li>
            <li><strong>Play history.</strong> Your designs for each case, check results, Runs, hints taken, points, streaks and daily activity counts.</li>
            <li><strong>Arcie.</strong> Your settings for the guide character, a short record of what he has recently said to you and where you got stuck, and which screen and case events he reacted to. His lines and voice are produced by models we run on our own servers.</li>
            <li><strong>Waiting list and emails.</strong> Your email address if you join the waiting list, and your Arena email preferences.</li>
          </ul>
        </Section>

        <Section id="cli">
          <p>
            The CLI contacts the hosted service only when you run a command that needs it, including commands you leave
            running such as <C>whiparc arena connect</C>. It has no background telemetry, usage reporting or crash
            reporting. By default it talks to <C>https://api.whiparc.com</C>; the opt-in Sandbox beta also uses{' '}
            <C>https://gateway.whiparc.com</C>. You can point it at another server with <C>--api-url</C> or the{' '}
            <C>config</C> command.
          </p>
          <h3>Projects and deployments</h3>
          <Commands rows={cliRows} />
          <h3>Whiparc Arena</h3>
          <Commands rows={arenaRows} />
          <h3>What it stores on your computer</h3>
          <ul>
            <li><C>.whiparc/config.json</C> in your home directory: your settings and, after <C>whiparc login</C>, a session token. <C>whiparc logout</C> removes the token.</li>
            <li><C>.whiparc/arena.json</C>: the Arena pairing token. <C>whiparc arena logout</C> ends it on our server and removes it. If the server cannot be reached, only your copy is removed and the CLI says so; you can then sign that device out from your account page.</li>
            <li><C>.whiparc/arena-plugins</C> and <C>.whiparc/sandbox</C>: downloaded Terraform plugins, and the files and keys of the Sandbox Agent.</li>
            <li>A temporary folder for each Arena run, removed afterwards. It is left in place if the sandbox cannot be cleaned up, so that you can do it.</li>
          </ul>
          <p>The Windows installer is per-user and writes only to your user profile.</p>
          <h3>Other software it uses</h3>
          <p>
            Arena play runs LocalStack and Terraform in Docker on your computer, which downloads their images from Docker
            Hub and the AWS plugin from the Terraform Registry. Those services see your IP address and apply their own
            privacy policies. For Arena play the CLI switches off LocalStack&apos;s usage events and Terraform&apos;s version
            check. The sandbox uses made-up credentials; your cloud credentials are not used.
          </p>
        </Section>

        <Section id="use">
          <ul>
            <li>To provide the service: authenticate you, store and sync your workspaces, run the deployments you start, and show your team its activity.</li>
            <li>To run the Arena: grade your solutions, keep points, streaks and the leaderboard, and send a Run to your own computer when you have connected it.</li>
            <li>To send transactional email: address verification, password resets, email-change confirmation and team invitations.</li>
            <li>To process payments and manage subscriptions.</li>
            <li>To protect the service: rate limiting and abuse prevention.</li>
            <li>To respond to messages you send us, and to send the newsletter only if you subscribed to it.</li>
          </ul>
        </Section>

        <Section id="share">
          <p>We use a small number of providers to run the service, each only for the purpose below:</p>
          <ul>
            <li><strong>Paddle</strong> processes subscription payments and acts as merchant of record. Checkout happens on Paddle&apos;s own pages and overlay.</li>
            <li><strong>Resend</strong> delivers transactional email.</li>
            <li><strong>Google and GitHub</strong> authenticate you only if you choose to sign in with them.</li>
            <li><strong>Your own cloud providers.</strong> When you run a deployment, Whiparc uses the credentials you supplied to call the provider you selected, such as AWS. That traffic is between the runner and your provider.</li>
            <li><strong>Your teammates.</strong> Anything in a shared project is visible to that project&apos;s members according to their role.</li>
          </ul>
          <p>We may also disclose data when the law requires it or to protect the security of the service and its users.</p>
        </Section>

        <Section id="retention">
          <p>
            We keep your data while your account is active. You can download a copy of your account data from your account
            page and delete your account there as well. Deleting an account removes the user record, linked sign-in
            identities, avatar, and the projects, canvases, snapshots, custom nodes, stored credentials and paired agents
            that belong to it, your Arena and Arcie records, and teams you own. A team you own must first have its other members removed and any
            live paid subscription cancelled. Copies held by our payment and email providers, and routine backups, are
            removed on their own schedules.
          </p>
          <p>
            Arena run logs are deleted after 7 days, and Arcie&apos;s record of screen events after 30 days. The name of a
            computer used with <C>whiparc arena connect</C> is removed when you stop the command with Ctrl+C or delete
            your account; if it stops any other way, the name stays until you next connect.
          </p>
        </Section>

        <Section id="security">
          <p>
            Passwords are hashed with bcrypt, cloud credentials are encrypted at rest, and the hosted endpoints are served
            over HTTPS. No system is perfectly secure. Report a vulnerability through the process in our{' '}
            <a href="https://github.com/whiparc/whiparc/blob/main/SECURITY.md">security policy</a>.
          </p>
        </Section>

        <Section id="rights">
          <p>
            Depending on where you live, you may have the right to access, correct, export, delete or restrict the
            processing of your personal data, and to object to it. Most of this is available directly in your account
            settings; for anything else, contact us using the details below and we will respond within a reasonable time.
            You can unsubscribe from the newsletter at any time using the link in any issue.
          </p>
        </Section>

        <Section id="children">
          <p>Whiparc is a developer tool and is not directed at children. We do not knowingly collect data from children.</p>
        </Section>

        <Section id="changes">
          <p>
            When we change this policy we will update the date at the top of this page. For material changes affecting
            registered users we will also notify them by email.
          </p>
        </Section>

        <Section id="contact">
          <p>
            Questions or requests about your data: use the <Link href="/contact">contact form</Link>.
          </p>
        </Section>
      </main>
    </ArenaFrame>
  );
}
