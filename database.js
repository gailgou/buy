const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'ecommerce.db');
const dbBackupPath = path.join(__dirname, 'ecommerce_backup.db');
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

async function tableExists(tableName) {
  const result = await getQuery(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    [tableName]
  );
  return result !== undefined;
}

async function columnExists(tableName, columnName) {
  const result = await getQuery(`PRAGMA table_info(${tableName})`);
  if (!result) return false;
  
  const columns = await allQuery(`PRAGMA table_info(${tableName})`);
  return columns.some(col => col.name === columnName);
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

  const productsTableExists = await tableExists('products');
  const productsHasSpecColumns = productsTableExists && await columnExists('products', 'has_specs');

  if (!productsTableExists) {
    await runQuery(`
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        image TEXT,
        stock INTEGER DEFAULT 0,
        price REAL NOT NULL,
        description TEXT,
        has_specs INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } else if (!productsHasSpecColumns) {
    try {
      await runQuery(`ALTER TABLE products ADD COLUMN has_specs INTEGER DEFAULT 0`);
    } catch (e) {
      console.log('Column already exists or error:', e.message);
    }
  }

  const ordersTableExists = await tableExists('orders');
  const ordersHasSpecColumns = ordersTableExists && await columnExists('orders', 'sku_id');

  if (!ordersTableExists) {
    await runQuery(`
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        sku_id INTEGER,
        quantity INTEGER NOT NULL,
        total_price REAL NOT NULL,
        status TEXT DEFAULT 'unpaid',
        spec_text TEXT,
        spec_image TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (sku_id) REFERENCES product_skus(id)
      )
    `);
  } else if (!ordersHasSpecColumns) {
    try {
      await runQuery(`ALTER TABLE orders ADD COLUMN sku_id INTEGER`);
      await runQuery(`ALTER TABLE orders ADD COLUMN spec_text TEXT`);
      await runQuery(`ALTER TABLE orders ADD COLUMN spec_image TEXT`);
    } catch (e) {
      console.log('Column already exists or error:', e.message);
    }
  }

  const cartTableExists = await tableExists('cart');
  const cartHasSpecColumns = cartTableExists && await columnExists('cart', 'sku_id');

  if (!cartTableExists) {
    await runQuery(`
      CREATE TABLE cart (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        session_id TEXT,
        product_id INTEGER NOT NULL,
        sku_id INTEGER,
        quantity INTEGER NOT NULL DEFAULT 1,
        spec_text TEXT,
        spec_image TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        FOREIGN KEY (product_id) REFERENCES products(id),
        FOREIGN KEY (sku_id) REFERENCES product_skus(id),
        UNIQUE(user_id, product_id, sku_id),
        UNIQUE(session_id, product_id, sku_id)
      )
    `);
  } else if (!cartHasSpecColumns) {
    try {
      await runQuery(`ALTER TABLE cart ADD COLUMN sku_id INTEGER`);
      await runQuery(`ALTER TABLE cart ADD COLUMN spec_text TEXT`);
      await runQuery(`ALTER TABLE cart ADD COLUMN spec_image TEXT`);
    } catch (e) {
      console.log('Column already exists or error:', e.message);
    }
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS spec_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS spec_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      image TEXT,
      sort_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES spec_categories(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS product_skus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      spec_combination TEXT NOT NULL,
      price REAL NOT NULL,
      original_price REAL,
      stock INTEGER DEFAULT 0,
      image TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS sku_spec_values (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      option_id INTEGER NOT NULL,
      option_name TEXT NOT NULL,
      FOREIGN KEY (sku_id) REFERENCES product_skus(id),
      FOREIGN KEY (category_id) REFERENCES spec_categories(id),
      FOREIGN KEY (option_id) REFERENCES spec_options(id)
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
