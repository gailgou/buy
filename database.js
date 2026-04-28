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
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);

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
    CREATE TABLE IF NOT EXISTS themes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      description TEXT,
      primary_color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      background_color TEXT NOT NULL,
      text_color TEXT NOT NULL,
      card_background TEXT NOT NULL,
      is_enabled INTEGER DEFAULT 1,
      is_default INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const userTableCheck = await getQuery(`
    SELECT name FROM pragma_table_info('users') WHERE name = 'theme_id'
  `);
  if (!userTableCheck) {
    await runQuery(`
      ALTER TABLE users ADD COLUMN theme_id INTEGER REFERENCES themes(id)
    `);
  }

  const defaultThemeCheck = await getQuery('SELECT COUNT(*) as count FROM themes');
  if (defaultThemeCheck.count === 0) {
    const defaultThemes = [
      {
        name: 'default',
        display_name: '默认主题',
        description: '系统默认的渐变紫色主题',
        primary_color: '#667eea',
        secondary_color: '#764ba2',
        accent_color: '#e74c3c',
        background_color: '#f5f7fa',
        text_color: '#333333',
        card_background: '#ffffff',
        is_default: 1
      },
      {
        name: 'dark',
        display_name: '暗黑模式',
        description: '深色护眼主题，适合夜间使用',
        primary_color: '#4a9eff',
        secondary_color: '#2d8aff',
        accent_color: '#ff6b6b',
        background_color: '#1a1a2e',
        text_color: '#e0e0e0',
        card_background: '#16213e',
        is_default: 0
      },
      {
        name: 'blue',
        display_name: '蓝色主题',
        description: '清新的海洋蓝色风格',
        primary_color: '#00b4d8',
        secondary_color: '#0077b6',
        accent_color: '#e63946',
        background_color: '#f1faee',
        text_color: '#1d3557',
        card_background: '#ffffff',
        is_default: 0
      },
      {
        name: 'orange',
        display_name: '橙色主题',
        description: '温暖活力的橙色风格',
        primary_color: '#ff7e5f',
        secondary_color: '#feb47b',
        accent_color: '#27ae60',
        background_color: '#fef9f5',
        text_color: '#333333',
        card_background: '#ffffff',
        is_default: 0
      },
      {
        name: 'green',
        display_name: '绿色主题',
        description: '自然清新的绿色风格',
        primary_color: '#2ecc71',
        secondary_color: '#27ae60',
        accent_color: '#e74c3c',
        background_color: '#e8f5e9',
        text_color: '#1b5e20',
        card_background: '#ffffff',
        is_default: 0
      }
    ];

    for (const theme of defaultThemes) {
      await runQuery(`
        INSERT INTO themes (name, display_name, description, primary_color, secondary_color, accent_color, background_color, text_color, card_background, is_enabled, is_default)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      `, [
        theme.name,
        theme.display_name,
        theme.description,
        theme.primary_color,
        theme.secondary_color,
        theme.accent_color,
        theme.background_color,
        theme.text_color,
        theme.card_background,
        theme.is_default
      ]);
    }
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
