const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');

const dbPath = path.join(__dirname, 'ecommerce.db');
const db = new sqlite3.Database(dbPath);

function runQuery(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
}

function getQuery(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function allQuery(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

async function initDatabase() {
  await runQuery(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      balance REAL DEFAULT 0,
      is_admin INTEGER DEFAULT 0,
      growth_value REAL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      image TEXT,
      stock INTEGER DEFAULT 0,
      price REAL NOT NULL,
      description TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      total_price REAL NOT NULL,
      status TEXT DEFAULT 'unpaid',
      coupon_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (coupon_id) REFERENCES coupons(id)
    )
  `);

  try {
    await runQuery('ALTER TABLE orders ADD COLUMN coupon_id INTEGER');
  } catch (e) {
  }

  try {
    await runQuery('ALTER TABLE users ADD COLUMN growth_value REAL DEFAULT 0');
  } catch (e) {
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS cart (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      session_id TEXT,
      product_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      UNIQUE(user_id, product_id),
      UNIQUE(session_id, product_id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS user_levels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      level_name TEXT NOT NULL,
      min_growth REAL NOT NULL,
      max_growth REAL,
      coupon_amount REAL NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      level_id INTEGER,
      amount REAL NOT NULL,
      is_used INTEGER DEFAULT 0,
      used_at DATETIME,
      order_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (level_id) REFERENCES user_levels(id),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS user_level_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      level_id INTEGER NOT NULL,
      claimed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (level_id) REFERENCES user_levels(id),
      UNIQUE(user_id, level_id)
    )
  `);

  const adminCheck = await getQuery('SELECT * FROM users WHERE username = ?', ['admin']);
  if (!adminCheck) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    await runQuery(`
      INSERT INTO users (username, password, balance, is_admin)
      VALUES (?, ?, ?, ?)
    `, ['admin', hashedPassword, 0, 1]);
  }

  const sampleProducts = await getQuery('SELECT COUNT(*) as count FROM products');
  if (sampleProducts.count === 0) {
    const products = [
      {
        name: '智能手机 Pro Max',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=sleek%20smartphone%20product%20photo%20white%20background&image_size=square',
        stock: 50,
        price: 6999.99,
        description: '最新款智能手机，搭载旗舰处理器，超大屏幕，超长续航'
      },
      {
        name: '无线蓝牙耳机',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=wireless%20earbuds%20product%20photo%20white%20background&image_size=square',
        stock: 200,
        price: 299.00,
        description: '高品质无线蓝牙耳机，降噪功能，续航40小时'
      },
      {
        name: '机械键盘',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=mechanical%20keyboard%20RGB%20backlit%20product%20photo&image_size=square',
        stock: 100,
        price: 599.00,
        description: 'RGB背光机械键盘，青轴手感，游戏办公两相宜'
      },
      {
        name: '智能手表',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=smartwatch%20fitness%20tracker%20product%20photo&image_size=square',
        stock: 80,
        price: 1999.00,
        description: '全天候健康监测，GPS定位，防水50米'
      },
      {
        name: '便携式充电宝',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=portable%20power%20bank%2020000mah%20product%20photo&image_size=square',
        stock: 300,
        price: 199.00,
        description: '20000mAh大容量，支持快充，多接口输出'
      },
      {
        name: '平板电脑',
        image: 'https://trae-api-cn.mchost.guru/api/ide/v1/text_to_image?prompt=tablet%20computer%2010%20inch%20product%20photo&image_size=square',
        stock: 60,
        price: 3999.00,
        description: '10.9英寸高清屏幕，触控笔支持，生产力工具'
      }
    ];

    for (const p of products) {
      await runQuery(`
        INSERT INTO products (name, image, stock, price, description)
        VALUES (?, ?, ?, ?, ?)
      `, [p.name, p.image, p.stock, p.price, p.description]);
    }
  }

  const sampleLevels = await getQuery('SELECT COUNT(*) as count FROM user_levels');
  if (sampleLevels.count === 0) {
    const levels = [
      { level_name: '普通会员', min_growth: 0, max_growth: 999, coupon_amount: 10, sort_order: 1 },
      { level_name: '银卡会员', min_growth: 1000, max_growth: 4999, coupon_amount: 30, sort_order: 2 },
      { level_name: '金卡会员', min_growth: 5000, max_growth: 9999, coupon_amount: 80, sort_order: 3 },
      { level_name: '钻石会员', min_growth: 10000, max_growth: null, coupon_amount: 200, sort_order: 4 }
    ];

    for (const l of levels) {
      await runQuery(`
        INSERT INTO user_levels (level_name, min_growth, max_growth, coupon_amount, sort_order)
        VALUES (?, ?, ?, ?, ?)
      `, [l.level_name, l.min_growth, l.max_growth, l.coupon_amount, l.sort_order]);
    }
  }
}

initDatabase().then(() => {
  console.log('数据库初始化完成');
}).catch(err => {
  console.error('数据库初始化失败:', err);
});

module.exports = {
  db,
  runQuery,
  getQuery,
  allQuery
};
