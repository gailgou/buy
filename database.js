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
      shipping_company TEXT,
      tracking_number TEXT,
      shipped_at DATETIME,
      return_logistics_company TEXT,
      return_tracking_number TEXT,
      refund_reason TEXT,
      refunded_at DATETIME,
      delivered_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  const cols = await allQuery(`PRAGMA table_info(orders)`);
  const colNames = cols.map(c => c.name);
  
  try {
    if (!colNames.includes('shipping_company')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN shipping_company TEXT`);
    }
    if (!colNames.includes('tracking_number')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN tracking_number TEXT`);
    }
    if (!colNames.includes('shipped_at')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN shipped_at DATETIME`);
    }
    if (!colNames.includes('return_logistics_company')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN return_logistics_company TEXT`);
    }
    if (!colNames.includes('return_tracking_number')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN return_tracking_number TEXT`);
    }
    if (!colNames.includes('refund_reason')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN refund_reason TEXT`);
    }
    if (!colNames.includes('refunded_at')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN refunded_at DATETIME`);
    }
    if (!colNames.includes('delivered_at')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN delivered_at DATETIME`);
    }
    if (!colNames.includes('updated_at')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN updated_at DATETIME`);
    }
  } catch (err) {
    console.log('检查表结构时出错:', err);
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
    CREATE TABLE IF NOT EXISTS promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      min_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      start_time DATETIME NOT NULL,
      end_time DATETIME NOT NULL,
      status INTEGER DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const promotionCols = await allQuery(`PRAGMA table_info(promotions)`);
  const promotionColNames = promotionCols.map(c => c.name);
  
  try {
    if (!promotionColNames.includes('max_discount')) {
      await runQuery(`ALTER TABLE promotions ADD COLUMN max_discount REAL DEFAULT 0`);
    }
    if (!promotionColNames.includes('is_stackable')) {
      await runQuery(`ALTER TABLE promotions ADD COLUMN is_stackable INTEGER DEFAULT 1`);
    }
  } catch (err) {
    console.log('检查活动表结构时出错:', err);
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS order_promotions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      promotion_id INTEGER NOT NULL,
      promotion_name TEXT NOT NULL,
      min_amount REAL NOT NULL,
      discount_amount REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (promotion_id) REFERENCES promotions(id)
    )
  `);

  const orderCols = await allQuery(`PRAGMA table_info(orders)`);
  const orderColNames = orderCols.map(c => c.name);
  
  try {
    if (!orderColNames.includes('original_total')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN original_total REAL DEFAULT 0`);
    }
    if (!orderColNames.includes('discount_amount')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN discount_amount REAL DEFAULT 0`);
    }
    if (!orderColNames.includes('promotion_applied')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN promotion_applied INTEGER DEFAULT 0`);
    }
  } catch (err) {
    console.log('检查订单表满减字段时出错:', err);
  }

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
