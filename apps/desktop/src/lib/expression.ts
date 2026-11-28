import { parse, type Expression } from 'acorn';

// 解释器只识别显式列出的数学函数；语法树中的名字不会在浏览器全局对象上查找。
const functions = new Map<string, (...args: number[]) => number>([
  ['abs', Math.abs], ['ceil', Math.ceil], ['floor', Math.floor], ['round', Math.round],
  ['sqrt', Math.sqrt], ['min', Math.min], ['max', Math.max], ['pow', Math.pow],
  ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['log', Math.log],
]);

function numeric(node: Expression, constants: Map<string, number>, depth = 0): number {
  if (depth > 32) throw new Error('depth');
  const value = (child: Expression) => numeric(child, constants, depth + 1);
  if (node.type === 'Literal' && typeof node.value === 'number') return node.value;
  if (node.type === 'Identifier' && constants.has(node.name)) return constants.get(node.name)!;
  if (node.type === 'UnaryExpression') {
    if (node.operator === '-') return -value(node.argument);
    if (node.operator === '+') return value(node.argument);
  }
  if (node.type === 'BinaryExpression' && node.left.type !== 'PrivateIdentifier') {
    const left = value(node.left), right = value(node.right);
    switch (node.operator) {
      case '+': return left + right;
      case '-': return left - right;
      case '*': return left * right;
      case '/': return left / right;
      case '%': return left % right;
      case '**': return left ** right;
    }
  }
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
    const { object, property, computed } = node.callee;
    if (!computed && object.type === 'Identifier' && object.name === 'Math' && property.type === 'Identifier') {
      const fn = functions.get(property.name);
      if (fn) return fn(...node.arguments.map((arg) => {
        if (arg.type === 'SpreadElement') throw new Error('spread');
        return value(arg);
      }));
    }
  }
  throw new Error('expression');
}

export function runExpression(source: string): string {
  if (source.length > 2048) throw new Error('length');
  const program = parse(source, { ecmaVersion: 2022 });
  const constants = new Map<string, number>();
  const output: number[] = [];
  for (const statement of program.body) {
    if (statement.type === 'VariableDeclaration' && statement.kind === 'const') {
      for (const declaration of statement.declarations) {
        if (declaration.id.type !== 'Identifier' || !declaration.init) throw new Error('declaration');
        constants.set(declaration.id.name, numeric(declaration.init, constants));
      }
      continue;
    }
    if (statement.type !== 'ExpressionStatement') throw new Error('statement');
    const expression = statement.expression;
    if (expression.type === 'CallExpression' && expression.callee.type === 'MemberExpression') {
      const { object, property, computed } = expression.callee;
      if (!computed && object.type === 'Identifier' && object.name === 'console' &&
        property.type === 'Identifier' && property.name === 'log') {
        for (const argument of expression.arguments) {
          if (argument.type === 'SpreadElement') throw new Error('spread');
          output.push(numeric(argument, constants));
        }
        continue;
      }
    }
    output.push(numeric(expression, constants));
  }
  if (!output.length) throw new Error('empty');
  return output.join('\n');
}
