#!/usr/bin/env node
/**
 * LEGIO Build-Time Crash Prevention Gate
 *
 * Uses the TypeScript compiler AST to catch high-impact React runtime crash bugs
 * that `tsc` alone does not check:
 *  1. React Rules of Hooks: calling a hook after an early `return` (React Error #310)
 *  2. React Rules of Hooks: calling a hook inside an `if`, ternary, `&&`/`||`, loop, or `switch`
 */

import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const SRC_DIR = path.resolve(process.cwd(), 'src');

const isHookName = (name) => /^use[A-Z0-9]/.test(name);

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (fullPath.endsWith('.tsx') || fullPath.endsWith('.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

const errors = [];

function checkComponentOrHookBody(relPath, fnName, block, sf) {
  if (!block || !ts.isBlock(block)) return;
  let firstEarlyReturnLine = null;

  for (const stmt of block.statements) {
    const stmtLine = sf.getLineAndCharacterOfPosition(stmt.getStart()).line + 1;

    function scanStatement(node, inConditional) {
      // Do not descend into nested functions / callbacks (they have their own scope)
      if (ts.isFunctionLike(node)) return;

      if (ts.isCallExpression(node)) {
        const expr = node.expression;
        let calledName = '';
        if (ts.isIdentifier(expr)) {
          calledName = expr.text;
        } else if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression) && expr.expression.text === 'React') {
          calledName = expr.name.text;
        }

        if (calledName && isHookName(calledName)) {
          const hookLine = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          if (firstEarlyReturnLine !== null) {
            errors.push(
              `[HOOK-AFTER-RETURN] ${relPath}:${hookLine} in ${fnName}() — ${calledName}() called after early return on line ${firstEarlyReturnLine}`
            );
          }
          if (inConditional) {
            errors.push(
              `[CONDITIONAL-HOOK] ${relPath}:${hookLine} in ${fnName}() — ${calledName}() called inside a conditional or loop`
            );
          }
        }
      }

      const entersConditional =
        inConditional ||
        ts.isIfStatement(node) ||
        ts.isConditionalExpression(node) ||
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isWhileStatement(node) ||
        ts.isDoStatement(node) ||
        ts.isSwitchStatement(node) ||
        (ts.isBinaryExpression(node) &&
          (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
            node.operatorToken.kind === ts.SyntaxKind.BarBarToken));

      ts.forEachChild(node, (child) => scanStatement(child, entersConditional));
    }

    scanStatement(stmt, false);

    // Track if this top-level statement can return early from the component/hook
    if (firstEarlyReturnLine === null) {
      if (ts.isReturnStatement(stmt)) {
        firstEarlyReturnLine = stmtLine;
      } else if (ts.isIfStatement(stmt)) {
        let hasDirectReturn = false;
        const findDirectReturn = (n) => {
          if (ts.isFunctionLike(n)) return;
          if (ts.isReturnStatement(n)) hasDirectReturn = true;
          ts.forEachChild(n, findDirectReturn);
        };
        findDirectReturn(stmt);
        if (hasDirectReturn) firstEarlyReturnLine = stmtLine;
      }
    }
  }
}

for (const absFile of walkFiles(SRC_DIR)) {
  const relFile = path.relative(process.cwd(), absFile);
  const code = fs.readFileSync(absFile, 'utf8');
  const sf = ts.createSourceFile(absFile, code, ts.ScriptTarget.Latest, true);

  function visit(node) {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      (/^[A-Z]/.test(node.name.text) || isHookName(node.name.text)) &&
      node.initializer &&
      (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
    ) {
      checkComponentOrHookBody(relFile, node.name.text, node.initializer.body, sf);
    } else if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      (/^[A-Z]/.test(node.name.text) || isHookName(node.name.text)) &&
      node.body
    ) {
      checkComponentOrHookBody(relFile, node.name.text, node.body, sf);
    }
    ts.forEachChild(node, visit);
  }

  visit(sf);
}

if (errors.length > 0) {
  console.error('\n❌ LEGIO Safety Check failed — potential runtime crashes detected:\n');
  for (const err of errors) {
    console.error(`  • ${err}`);
  }
  console.error('');
  process.exit(1);
}

console.log('✓ LEGIO safety check passed (0 React Rules-of-Hooks violations).');
