/*  Dense linear algebra for small symmetric positive definite systems (normal equations).
 *  Matrices are Float64Array, row-major, n x n.
 */
Y.defineCore('linalg', function (Y) {
  'use strict';

  function cholesky(A, n) {
    var L = new Float64Array(n * n);
    for (var i = 0; i < n; i++) {
      for (var j = 0; j <= i; j++) {
        var s = A[i * n + j];
        for (var k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
        if (i === j) {
          if (!(s > 0) || !isFinite(s)) return null;
          L[i * n + i] = Math.sqrt(s);
        } else {
          L[i * n + j] = s / L[j * n + j];
        }
      }
    }
    return L;
  }

  function cholSolve(L, b, n) {
    var x = new Float64Array(n), i, k, s;
    for (i = 0; i < n; i++) {               // L y = b
      s = b[i];
      for (k = 0; k < i; k++) s -= L[i * n + k] * x[k];
      x[i] = s / L[i * n + i];
    }
    for (i = n - 1; i >= 0; i--) {          // L^T x = y
      s = x[i];
      for (k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
      x[i] = s / L[i * n + i];
    }
    return x;
  }

  // solve A x = b; if A is not numerically PD, retry with a growing ridge. Returns null on failure.
  function solveSPD(A, b, n) {
    var L = cholesky(A, n);
    if (L) return cholSolve(L, b, n);
    var tr = 0, i;
    for (i = 0; i < n; i++) tr += Math.abs(A[i * n + i]);
    var ridge = (tr / Math.max(n, 1)) * 1e-12 || 1e-300;
    for (var attempt = 0; attempt < 8; attempt++, ridge *= 100) {
      var B = Float64Array.from(A);
      for (i = 0; i < n; i++) B[i * n + i] += ridge;
      L = cholesky(B, n);
      if (L) return cholSolve(L, b, n);
    }
    return null;
  }

  function invSPD(A, n) {
    var L = cholesky(A, n);
    if (!L) return null;
    var inv = new Float64Array(n * n), e = new Float64Array(n);
    for (var j = 0; j < n; j++) {
      e.fill(0); e[j] = 1;
      var col = cholSolve(L, e, n);
      for (var i = 0; i < n; i++) inv[i * n + j] = col[i];
    }
    return inv;
  }

  // Columns of a Gram matrix M (n x n, JᵀJ) that depend on the kept columns before them, found by a Cholesky that
  // skips such columns (pivot not above TOL of the diagonal). off: 1 = column already left out (on a limit); the
  // dependent columns are added to it. Returns und: 1 for each parameter of a dependency (the dependent column and
  // the earlier columns it is made of), whose value the data do not determine.
  // A column depends on the others when less than TOL of its square is left without them. The derivatives are differences, with an error of up to 1e-5 for a
  // small resistance in series with a large one, and a parameter that is determined only so little would have an error of 1000 % or more.
  var TOL = 1e-10;
  function dependent(M, n, off, scale) {
    var L = new Float64Array(n * n), und = new Uint8Array(n), c = new Float64Array(n), j, k, r, m, t;
    var floor = scale > 0 ? 1e-12 * scale : 0;
    for (j = 0; j < n; j++) {
      if (off[j]) continue;
      if (!(M[j * n + j] > floor)) { off[j] = 1; und[j] = 1; continue; }
      var s = M[j * n + j];
      for (k = 0; k < j; k++) if (!off[k]) s -= L[j * n + k] * L[j * n + k];
      if (!(s > TOL * M[j * n + j])) {
        off[j] = 1; und[j] = 1;
        c.fill(0);                                                // column j = sum of c_k column k: L_KKᵀ c = row j of L
        for (k = j - 1; k >= 0; k--) {
          if (off[k]) continue;
          t = L[j * n + k];
          for (m = k + 1; m < j; m++) if (!off[m]) t -= L[m * n + k] * c[m];
          c[k] = t / L[k * n + k];
          if (Math.abs(c[k]) * Math.sqrt(M[k * n + k]) > 1e-6 * Math.sqrt(M[j * n + j])) und[k] = 1;
        }
        continue;
      }
      L[j * n + j] = Math.sqrt(s);
      for (r = j + 1; r < n; r++) {
        if (off[r]) continue;
        t = M[r * n + j];
        for (k = 0; k < j; k++) if (!off[k]) t -= L[r * n + k] * L[j * n + k];
        L[r * n + j] = t / L[j * n + j];
      }
    }
    return und;
  }

  Y.linalg = { cholesky: cholesky, cholSolve: cholSolve, solveSPD: solveSPD, invSPD: invSPD, dependent: dependent };
});
