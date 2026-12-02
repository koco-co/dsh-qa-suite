/**
 * 生成数据库测试用的本机 SQLite 示例库：examples/target/demo.sqlite
 * 运行：node scripts/make-demo-db.mjs
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const file = resolve(root, 'examples/target/demo.sqlite')
mkdirSync(dirname(file), { recursive: true })
rmSync(file, { force: true })
const sql = `
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, role TEXT NOT NULL, created_at TEXT);
CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, price REAL NOT NULL, stock INTEGER NOT NULL DEFAULT 0);
CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_no TEXT NOT NULL UNIQUE, user_id INTEGER NOT NULL, product_id INTEGER NOT NULL, quantity INTEGER NOT NULL, total REAL NOT NULL, created_at TEXT);
INSERT INTO users (username, role, created_at) VALUES ('demo', 'buyer', '2026-12-01T10:00:00Z'), ('admin', 'admin', '2026-12-01T09:00:00Z');
INSERT INTO products (name, price, stock) VALUES ('机械键盘', 399.0, 12), ('编程鼠标', 199.0, 30), ('显示器支架', 129.0, 8);
INSERT INTO orders (order_no, user_id, product_id, quantity, total, created_at) VALUES ('ORD-1001', 1, 1, 1, 399.0, '2026-12-02T12:00:00Z'), ('ORD-1002', 1, 2, 2, 398.0, '2026-12-02T13:00:00Z');
`
execFileSync('sqlite3', [file, sql])
console.log(`demo sqlite created: ${file}`)
