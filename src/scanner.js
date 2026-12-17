const fs = require('fs');
const path = require('path');

function normalizeLicense(raw) {
  if (!raw) return 'UNKNOWN';
  if (typeof raw === 'string') return raw.trim().toUpperCase();
  if (typeof raw === 'object' && raw.type) return String(raw.type).trim().toUpperCase();
  if (Array.isArray(raw)) return raw.map(normalizeLicense).join(' OR ');
  return 'UNKNOWN';
}

function isDenied(licenseStr, denyPrefixes) {
  const norm = normalizeLicense(licenseStr);
  if (norm === 'UNKNOWN') return false;
  // Split dual licenses by OR: if ANY alternative in an OR expression is permissive (not denied), allow it
  const orBranches = norm.replace(/[()]/g, '').split(/\s+OR\s+/i).map((s) => s.trim()).filter(Boolean);
  if (orBranches.length > 1) {
    const allDenied = orBranches.every((branch) => branchMatchesDeny(branch, denyPrefixes));
    return allDenied;
  }
  return branchMatchesDeny(norm, denyPrefixes);
}

function branchMatchesDeny(expr, denyPrefixes) {
  const tokens = expr.replace(/[()]/g, '').split(/\s+AND\s+/i).map((s) => s.trim()).filter(Boolean);
  for (const tok of tokens) {
    for (const pref of denyPrefixes) {
      const p = pref.trim().toUpperCase();
      if (!p) continue;
      if (tok === p || tok.startsWith(p + '-') || tok.startsWith(p + ' ') || tok.startsWith(p + 'V') || tok.startsWith(p + '.')) {
        return true;
      }
    }
  }
  return false;
}

function scanPackageLock(filePath) {
  const pkgs = [];
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const packagesObj = raw.packages || {};
  for (const [key, info] of Object.entries(packagesObj)) {
    if (!key) continue; // root package
    const name = info.name || key.replace(/^.*node_modules\//, '');
    const version = info.version || '';
    const license = normalizeLicense(info.license);
    pkgs.push({
      ecosystem: 'npm',
      name,
      version,
      license,
      source: path.basename(filePath),
    });
  }
  return pkgs;
}

function scanNodeModules(dirPath) {
  const pkgs = [];
  const nm = path.join(dirPath, 'node_modules');
  if (!fs.existsSync(nm) || !fs.statSync(nm).isDirectory()) return pkgs;
  const entries = fs.readdirSync(nm, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    if (ent.name.startsWith('@')) {
      const scoped = path.join(nm, ent.name);
      for (const sub of fs.readdirSync(scoped, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        const pj = path.join(scoped, sub.name, 'package.json');
        if (fs.existsSync(pj)) {
          try {
            const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
            pkgs.push({
              ecosystem: 'npm',
              name: j.name || `${ent.name}/${sub.name}`,
              version: j.version || '',
              license: normalizeLicense(j.license || j.licenses),
              source: 'node_modules',
            });
          } catch (_) {}
        }
      }
    } else {
      const pj = path.join(nm, ent.name, 'package.json');
      if (fs.existsSync(pj)) {
        try {
          const j = JSON.parse(fs.readFileSync(pj, 'utf8'));
          pkgs.push({
            ecosystem: 'npm',
            name: j.name || ent.name,
            version: j.version || '',
            license: normalizeLicense(j.license || j.licenses),
            source: 'node_modules',
          });
        } catch (_) {}
      }
    }
  }
  return pkgs;
}

function scanCargoLockOrPyproject(dirPath) {
  const pkgs = [];
  const py = path.join(dirPath, 'pyproject.toml');
  if (fs.existsSync(py)) {
    const txt = fs.readFileSync(py, 'utf8');
    const nameM = txt.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
    const licM = txt.match(/^\s*license\s*=\s*(?:\{\s*text\s*=\s*)?["']([^"']+)["']/m);
    if (nameM && licM) {
      pkgs.push({
        ecosystem: 'python',
        name: nameM[1],
        version: '',
        license: normalizeLicense(licM[1]),
        source: 'pyproject.toml',
      });
    }
  }
  return pkgs;
}

function scanWorkspaceLicenses(rootDir, options = {}) {
  const denyPrefixes = (options.denyLicenses || ['GPL', 'AGPL', 'SSPL', 'BUSL', 'CPAL'])
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
  const allowSet = new Set((options.allowPackages || []).map((x) => x.trim().toLowerCase()).filter(Boolean));

  const seen = new Map();
  const addAll = (list) => {
    for (const p of list) {
      const k = `${p.ecosystem}:${p.name}@${p.version}`;
      if (!seen.has(k) || seen.get(k).license === 'UNKNOWN') {
        seen.set(k, p);
      }
    }
  };

  const lockFile = path.join(rootDir, 'package-lock.json');
  if (fs.existsSync(lockFile)) {
    try {
      addAll(scanPackageLock(lockFile));
    } catch (_) {}
  }
  addAll(scanNodeModules(rootDir));
  addAll(scanCargoLockOrPyproject(rootDir));

  const packages = Array.from(seen.values());
  const violations = [];
  for (const pkg of packages) {
    if (allowSet.has(pkg.name.toLowerCase())) continue;
    if (isDenied(pkg.license, denyPrefixes)) {
      violations.push(pkg);
    }
  }

  return {
    packagesScanned: packages.length,
    violationsCount: violations.length,
    violations,
    packages,
    denyPrefixes,
  };
}

function buildSbomReport(scanResult) {
  return {
    spdxVersion: 'SPDX-2.3',
    tool: 'LicenseGuard CI v1.0.0',
    generatedAt: new Date().toISOString(),
    packagesScanned: scanResult.packagesScanned,
    violationsCount: scanResult.violationsCount,
    packages: scanResult.packages,
  };
}

module.exports = {
  normalizeLicense,
  isDenied,
  scanWorkspaceLicenses,
  buildSbomReport,
};
