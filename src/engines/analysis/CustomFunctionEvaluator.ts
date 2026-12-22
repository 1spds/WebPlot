export interface CompiledCustomFunction {
    expression: string;
    normalizedExpression: string;
    paramNames: string[];
    evaluate: (x: number, params: number[]) => number;
  }
  
  export interface CustomParameterExtraction {
    valid: boolean;
    paramNames: string[];
    normalizedExpression: string;
    error?: string;
  }
  
  type Token =
    | { type: 'number'; value: number }
    | { type: 'ident'; name: string }
    | { type: 'op'; op: '+' | '-' | '*' | '/' | '^' }
    | { type: 'lparen' }
    | { type: 'rparen' }
    | { type: 'comma' };
  
  type EvalClosure = (x: number, params: number[]) => number;
  
  const BUILTIN_CONSTANTS: Record<string, number> = {
    pi: Math.PI,
    PI: Math.PI,
    e: Math.E,
    E: Math.E,
  };
  
  const BUILTIN_FUNCTIONS: Record<string, (...args: number[]) => number> = {
    sin: (a) => Math.sin(a),
    cos: (a) => Math.cos(a),
    tan: (a) => Math.tan(a),
    asin: (a) => Math.asin(a),
    acos: (a) => Math.acos(a),
    atan: (a) => Math.atan(a),
    atan2: (y, x) => Math.atan2(y, x),
    sinh: (a) => Math.sinh(a),
    cosh: (a) => Math.cosh(a),
    tanh: (a) => Math.tanh(a),
    exp: (a) => Math.exp(a),
    ln: (a) => Math.log(a),
    log: (a) => Math.log(a),
    log10: (a) => Math.log10(a),
    log2: (a) => Math.log2(a),
    sqrt: (a) => Math.sqrt(a),
    cbrt: (a) => Math.cbrt(a),
    abs: (a) => Math.abs(a),
    pow: (a, b) => Math.pow(a, b),
    min: (...args) => Math.min(...args),
    max: (...args) => Math.max(...args),
  };
  
  function stripAssignmentPrefix(raw: string): string {
    const trimmed = raw.trim();
    // Strip optional "y =" or "f(x) =" prefix
    const match = trimmed.match(/^(?:[a-zA-Z_][a-zA-Z0-9_]*\s*(?:\(\s*x\s*\))?\s*=\s*)(.+)$/);
    return match ? match[1].trim() : trimmed;
  }
  
  function tokenize(expr: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
  
    while (i < expr.length) {
      const ch = expr[i];
  
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
  
      // Number literal (including scientific notation)
      if (/[0-9.]/.test(ch)) {
        const start = i;
        let hasDot = false;
        while (i < expr.length && (/[0-9]/.test(expr[i]) || (!hasDot && expr[i] === '.'))) {
          if (expr[i] === '.') hasDot = true;
          i++;
        }
        if (i < expr.length && (expr[i] === 'e' || expr[i] === 'E')) {
          const expStart = i;
          i++;
          if (i < expr.length && (expr[i] === '+' || expr[i] === '-')) {
            i++;
          }
          if (i < expr.length && /[0-9]/.test(expr[i])) {
            while (i < expr.length && /[0-9]/.test(expr[i])) i++;
          } else {
            i = expStart;
          }
        }
  
        const rawNum = expr.slice(start, i);
        const val = Number(rawNum);
        if (!Number.isFinite(val)) {
          throw new Error(`Invalid numeric literal "${rawNum}".`);
        }
  
        // Support implicit multiplication: e.g. "2x" or "2(x+1)"
        const prev = tokens[tokens.length - 1];
        if (prev && (prev.type === 'rparen' || prev.type === 'ident')) {
          tokens.push({ type: 'op', op: '*' });
        }
        tokens.push({ type: 'number', value: val });
        continue;
      }
  
      // Identifier (variable 'x', free parameter, constant, or math function)
      if (/[a-zA-Z_]/.test(ch)) {
        const start = i;
        while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
          i++;
        }
        const name = expr.slice(start, i);
  
        // Implicit multiplication after number or closing parenthesis: e.g. "2*x" written as "2x"
        const prev = tokens[tokens.length - 1];
        if (prev && (prev.type === 'number' || prev.type === 'rparen')) {
          tokens.push({ type: 'op', op: '*' });
        }
        tokens.push({ type: 'ident', name });
        continue;
      }
  
      if (ch === '(') {
        const prev = tokens[tokens.length - 1];
        // Implicit multiplication when "(" follows number, ")", or non-function identifier
        if (
          prev &&
          (prev.type === 'number' ||
            prev.type === 'rparen' ||
            (prev.type === 'ident' && !(prev.name in BUILTIN_FUNCTIONS)))
        ) {
          tokens.push({ type: 'op', op: '*' });
        }
        tokens.push({ type: 'lparen' });
        i++;
        continue;
      }
  
      if (ch === ')') {
        tokens.push({ type: 'rparen' });
        i++;
        continue;
      }
  
      if (ch === ',') {
        tokens.push({ type: 'comma' });
        i++;
        continue;
      }
  
      if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
        tokens.push({ type: 'op', op: ch });
        i++;
        continue;
      }
  
      throw new Error(`Unexpected character "${ch}" at position ${i + 1}.`);
    }
  
    return tokens;
  }
  
  /**
   * Compiles a user-supplied equation y = f(x; p1, p2, ...) into a fast AST closure
   * and discovers free parameter names in order of first appearance.
   */
  export function compileCustomFunction(rawExpression: string): CompiledCustomFunction {
    const normalized = stripAssignmentPrefix(rawExpression);
    if (!normalized) {
      throw new Error('Enter a valid mathematical expression in terms of x.');
    }
  
    const tokens = tokenize(normalized);
    if (tokens.length === 0) {
      throw new Error('Expression cannot be empty.');
    }
  
    let cursor = 0;
    const paramNames: string[] = [];
    const paramIndexMap = new Map<string, number>();
  
    const registerParam = (name: string): number => {
      const existing = paramIndexMap.get(name);
      if (existing !== undefined) return existing;
      const idx = paramNames.length;
      paramNames.push(name);
      paramIndexMap.set(name, idx);
      return idx;
    };
  
    const peek = (): Token | undefined => tokens[cursor];
    const consume = (): Token => tokens[cursor++];
  
    // Grammar:
    // Expr       -> Additive
    // Additive   -> Multiplicative ( ('+' | '-') Multiplicative )*
    // Multiplicative -> Unary ( ('*' | '/') Unary )*
    // Unary      -> ('+' | '-') Unary | Power
    // Power      -> Primary ( '^' Unary )?
    // Primary    -> Number | Ident '(' Args ')' | Ident | '(' Expr ')'
  
    const parseAdditive = (): EvalClosure => {
      let left = parseMultiplicative();
      while (true) {
        const tok = peek();
        if (tok && tok.type === 'op' && (tok.op === '+' || tok.op === '-')) {
          consume();
          const right = parseMultiplicative();
          const prevLeft = left;
          left =
            tok.op === '+'
              ? (x, p) => prevLeft(x, p) + right(x, p)
              : (x, p) => prevLeft(x, p) - right(x, p);
        } else {
          break;
        }
      }
      return left;
    };
  
    const parseMultiplicative = (): EvalClosure => {
      let left = parseUnary();
      while (true) {
        const tok = peek();
        if (tok && tok.type === 'op' && (tok.op === '*' || tok.op === '/')) {
          consume();
          const right = parseUnary();
          const prevLeft = left;
          left =
            tok.op === '*'
              ? (x, p) => prevLeft(x, p) * right(x, p)
              : (x, p) => prevLeft(x, p) / right(x, p);
        } else {
          break;
        }
      }
      return left;
    };
  
    const parseUnary = (): EvalClosure => {
      const tok = peek();
      if (tok && tok.type === 'op' && (tok.op === '+' || tok.op === '-')) {
        consume();
        const operand = parseUnary();
        return tok.op === '-' ? (x, p) => -operand(x, p) : operand;
      }
      return parsePower();
    };
  
    const parsePower = (): EvalClosure => {
      const base = parsePrimary();
      const tok = peek();
      if (tok && tok.type === 'op' && tok.op === '^') {
        consume();
        // Right-associative exponentiation (e.g. -x^2 = -(x^2), a^b^c = a^(b^c))
        const exponent = parseUnary();
        return (x, p) => Math.pow(base(x, p), exponent(x, p));
      }
      return base;
    };
  
    const parsePrimary = (): EvalClosure => {
      const tok = peek();
      if (!tok) {
        throw new Error('Unexpected end of expression.');
      }
  
      if (tok.type === 'number') {
        consume();
        const val = tok.value;
        return () => val;
      }
  
      if (tok.type === 'lparen') {
        consume();
        const inner = parseAdditive();
        const close = peek();
        if (!close || close.type !== 'rparen') {
          throw new Error('Missing closing parenthesis ")".');
        }
        consume();
        return inner;
      }
  
      if (tok.type === 'ident') {
        consume();
        const name = tok.name;
  
        // Function call: fn(arg1, arg2, ...)
        if (peek()?.type === 'lparen') {
          const fn = BUILTIN_FUNCTIONS[name];
          if (!fn) {
            throw new Error(`Unknown function "${name}()".`);
          }
          consume(); // '('
          const args: EvalClosure[] = [];
          if (peek()?.type !== 'rparen') {
            args.push(parseAdditive());
            while (peek()?.type === 'comma') {
              consume();
              args.push(parseAdditive());
            }
          }
          const close = peek();
          if (!close || close.type !== 'rparen') {
            throw new Error(`Missing closing ")" for ${name}().`);
          }
          consume();
          if (args.length === 0) {
            throw new Error(`Function "${name}()" requires at least one argument.`);
          }
          return (x, p) => fn(...args.map((arg) => arg(x, p)));
        }
  
        // Independent variable
        if (name === 'x') {
          return (x) => x;
        }
  
        // Built-in constant
        if (name in BUILTIN_CONSTANTS) {
          const cVal = BUILTIN_CONSTANTS[name];
          return () => cVal;
        }
  
        // Free regression parameter
        const pIdx = registerParam(name);
        return (_x, p) => p[pIdx];
      }
  
      throw new Error(`Unexpected token in expression.`);
    };
  
    const evaluate = parseAdditive();
  
    if (cursor < tokens.length) {
      throw new Error('Unexpected trailing syntax in expression.');
    }
  
    return {
      expression: rawExpression.trim(),
      normalizedExpression: normalized,
      paramNames,
      evaluate,
    };
  }
  
  /**
   * Helper for live UI parameter discovery while typing in the Nonlinear Fit dialog.
   */
  export function extractCustomParameters(
    rawExpression: string
  ): CustomParameterExtraction {
    try {
      const compiled = compileCustomFunction(rawExpression);
      return {
        valid: true,
        paramNames: compiled.paramNames,
        normalizedExpression: compiled.normalizedExpression,
      };
    } catch (err) {
      return {
        valid: false,
        paramNames: [],
        normalizedExpression: stripAssignmentPrefix(rawExpression),
        error: err instanceof Error ? err.message : 'Invalid equation syntax.',
      };
    }
  }
