const fs = require('fs');
const path = require('path');
const { scanWorkspaceLicenses, buildSbomReport } = require('./scanner');

const POLAR_ORG_ID = '851767e0-8e67-4d0e-aa95-508a41d0eb48';
const PRO_CHECKOUT_URL = 'https://buy.polar.sh/polar_cl_ELGOKqgG5b5O6wbTPh4XAA2TmsFTYIl5QpUP93tC5IE';

function getInput(name, def = '') {
  const key = 'INPUT_' + name.replace(/ /g, '_').toUpperCase();
  return (process.env[key] ?? def).trim();
}

function setOutput(name, value) {
  const outPath = process.env.GITHUB_OUTPUT;
  if (outPath) {
    fs.appendFileSync(outPath, `${name}=${value}\n`, 'utf8');
  }
}

async function validatePolarLicense(key) {
  if (!key || key.length < 8) return false;
  try {
    const res = await fetch('https://api.polar.sh/v1/customer-portal/license-keys/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ key, organization_id: POLAR_ORG_ID, benefit_id: '10cf7e62-558e-4aed-8c4d-dc044d5bf713' }),
    });
    if (!res.ok) return false;
    const data = await res.json();
    const st = String(data.status || '').toLowerCase();
    return st === 'granted';
  } catch (_) {
    return false;
  }
}

async function postPrComment(token, body) {
  const repo = process.env.GITHUB_REPOSITORY;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!token || !repo || !eventPath || !fs.existsSync(eventPath)) return;
  try {
    const ev = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
    const prNumber = ev?.pull_request?.number || ev?.number;
    if (!prNumber) return;
    await fetch(`https://api.github.com/repos/${repo}/issues/${prNumber}/comments`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'LicenseGuard-CI/1.0',
      },
      body: JSON.stringify({ body }),
    });
  } catch (_) {}
}

async function main() {
  const targetDir = path.resolve(process.env.GITHUB_WORKSPACE || process.cwd(), getInput('path', '.'));
  const denyLicenses = getInput('deny_licenses', 'GPL,AGPL,SSPL,BUSL,CPAL').split(',').map((s) => s.trim()).filter(Boolean);
  const allowRaw = getInput('allow_packages', '');
  const failOnViolation = getInput('fail_on_violation', 'true').toLowerCase() !== 'false';
  const githubToken = getInput('github_token', '');
  const licenseKey = getInput('license_key', '');
  const sbomFile = getInput('sbom_file', '');

  const isPro = await validatePolarLicense(licenseKey);
  const allowPackages = isPro ? allowRaw.split(',').map((s) => s.trim()).filter(Boolean) : [];
  if (allowRaw && !isPro) {
    console.log(`::warning::allow_packages requires LicenseGuard CI Pro (${PRO_CHECKOUT_URL}). Running with default deny policy.`);
  }

  const res = scanWorkspaceLicenses(targetDir, { denyLicenses, allowPackages });
  console.log(`LicenseGuard CI scanned ${res.packagesScanned} packages — ${res.violationsCount} policy violation(s).`);

  for (const v of res.violations) {
    console.log(`::error::Denied license "${v.license}" in ${v.ecosystem} package ${v.name}@${v.version} (${v.source})`);
  }

  if (sbomFile) {
    if (isPro) {
      const outPath = path.resolve(targetDir, sbomFile);
      fs.writeFileSync(outPath, JSON.stringify(buildSbomReport(res), null, 2), 'utf8');
      console.log(`Wrote SPDX-style license SBOM to ${outPath}`);
    } else {
      console.log(`::warning::sbom_file export is a LicenseGuard CI Pro feature (${PRO_CHECKOUT_URL}).`);
    }
  }

  const passed = res.violationsCount === 0;
  setOutput('packages_scanned', String(res.packagesScanned));
  setOutput('violations_count', String(res.violationsCount));
  setOutput('status', passed ? 'pass' : 'fail');

  if (githubToken) {
    const mdLines = [
      `### ${passed ? '✅' : '🚨'} LicenseGuard CI — Open-Source License Audit`,
      `- **Packages Scanned:** \`${res.packagesScanned}\``,
      `- **Policy Violations:** \`${res.violationsCount}\` (Denied: \`${denyLicenses.join(', ')}\`)`,
    ];
    if (res.violations.length) {
      mdLines.push('', '| Package | Version | License | Source |', '|---|---|---|---|');
      for (const v of res.violations.slice(0, 25)) {
        mdLines.push(`| \`${v.name}\` | \`${v.version}\` | **${v.license}** | ${v.source} |`);
      }
    }
    await postPrComment(githubToken, mdLines.join('\n'));
  }

  if (!passed && failOnViolation) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
