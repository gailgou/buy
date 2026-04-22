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
      is_seller INTEGER DEFAULT 0,
      shop_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const userCols = await allQuery(`PRAGMA table_info(users)`);
  const userColNames = userCols.map(c => c.name);
  
  try {
    if (!userColNames.includes('is_seller')) {
      await runQuery(`ALTER TABLE users ADD COLUMN is_seller INTEGER DEFAULT 0`);
    }
    if (!userColNames.includes('shop_id')) {
      await runQuery(`ALTER TABLE users ADD COLUMN shop_id INTEGER`);
    }
  } catch (err) {
    console.log('检查users表结构时出错:', err);
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      image TEXT,
      stock INTEGER DEFAULT 0,
      price REAL NOT NULL,
      description TEXT,
      shop_id INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const productCols = await allQuery(`PRAGMA table_info(products)`);
  const productColNames = productCols.map(c => c.name);
  
  try {
    if (!productColNames.includes('shop_id')) {
      await runQuery(`ALTER TABLE products ADD COLUMN shop_id INTEGER DEFAULT 0`);
    }
  } catch (err) {
    console.log('检查products表结构时出错:', err);
  }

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
      paid_at DATETIME,
      shipped_at DATETIME,
      return_logistics_company TEXT,
      return_tracking_number TEXT,
      refund_reason TEXT,
      refunded_at DATETIME,
      delivered_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      shop_id INTEGER DEFAULT 0,
      coupon_id INTEGER,
      discount_amount REAL DEFAULT 0,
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
    if (!colNames.includes('paid_at')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN paid_at DATETIME`);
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
    if (!colNames.includes('shop_id')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN shop_id INTEGER DEFAULT 0`);
    }
    if (!colNames.includes('coupon_id')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN coupon_id INTEGER`);
    }
    if (!colNames.includes('discount_amount')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN discount_amount REAL DEFAULT 0`);
    }
  } catch (err) {
    console.log('检查orders表结构时出错:', err);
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
    CREATE TABLE IF NOT EXISTS shops (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      logo TEXT,
      description TEXT,
      owner_id INTEGER NOT NULL,
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (owner_id) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS seller_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      shop_name TEXT NOT NULL,
      shop_description TEXT,
      contact_name TEXT,
      contact_phone TEXT,
      business_license TEXT,
      status TEXT DEFAULT 'pending',
      review_comment TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      reviewed_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code TEXT UNIQUE,
      shop_id INTEGER DEFAULT 0,
      discount_type TEXT DEFAULT 'fixed',
      discount_value REAL NOT NULL,
      min_order_amount REAL DEFAULT 0,
      total_quantity INTEGER DEFAULT 0,
      used_quantity INTEGER DEFAULT 0,
      valid_from DATETIME,
      valid_to DATETIME,
      status TEXT DEFAULT 'active',
      created_by INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (shop_id) REFERENCES shops(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS user_coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      coupon_id INTEGER NOT NULL,
      order_id INTEGER,
      status TEXT DEFAULT 'unused',
      received_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      used_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (coupon_id) REFERENCES coupons(id),
      FOREIGN KEY (order_id) REFERENCES orders(id),
      UNIQUE(user_id, coupon_id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      shop_id INTEGER DEFAULT 0,
      rating INTEGER NOT NULL,
      rating_type TEXT NOT NULL,
      content TEXT,
      is_anonymous INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id),
      FOREIGN KEY (shop_id) REFERENCES shops(id)
    )
  `);

  const reviewCols = await allQuery(`PRAGMA table_info(reviews)`);
  const reviewColNames = reviewCols.map(c => c.name);
  
  try {
    if (!reviewColNames.includes('has_additional_review')) {
      await runQuery(`ALTER TABLE reviews ADD COLUMN has_additional_review INTEGER DEFAULT 0`);
    }
    if (!reviewColNames.includes('service_rating')) {
      await runQuery(`ALTER TABLE reviews ADD COLUMN service_rating INTEGER`);
    }
    if (!reviewColNames.includes('logistics_rating')) {
      await runQuery(`ALTER TABLE reviews ADD COLUMN logistics_rating INTEGER`);
    }
  } catch (err) {
    console.log('检查reviews表结构时出错:', err);
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS review_medias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL,
      media_type TEXT NOT NULL,
      media_url TEXT NOT NULL,
      media_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (review_id) REFERENCES reviews(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS additional_reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      service_rating INTEGER,
      logistics_rating INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (review_id) REFERENCES reviews(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS additional_review_medias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      additional_review_id INTEGER NOT NULL,
      media_type TEXT NOT NULL,
      media_url TEXT NOT NULL,
      media_order INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (additional_review_id) REFERENCES additional_reviews(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS seller_replies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      review_id INTEGER NOT NULL,
      shop_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (review_id) REFERENCES reviews(id),
      FOREIGN KEY (shop_id) REFERENCES shops(id)
    )
  `);

  const orderReviewCols = await allQuery(`PRAGMA table_info(orders)`);
  const orderReviewColNames = orderReviewCols.map(c => c.name);
  
  try {
    if (!orderReviewColNames.includes('has_reviewed')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN has_reviewed INTEGER DEFAULT 0`);
    }
    if (!orderReviewColNames.includes('has_additional_review')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN has_additional_review INTEGER DEFAULT 0`);
    }
    if (!orderReviewColNames.includes('has_additional_reviewed')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN has_additional_reviewed INTEGER DEFAULT 0`);
    }
  } catch (err) {
    console.log('检查orders表结构时出错:', err);
  }

  await runQuery(`
    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      province TEXT NOT NULL,
      city TEXT NOT NULL,
      district TEXT NOT NULL,
      detail_address TEXT NOT NULL,
      is_default INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME,
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS address_change_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      old_name TEXT,
      old_phone TEXT,
      old_province TEXT,
      old_city TEXT,
      old_district TEXT,
      old_detail_address TEXT,
      new_name TEXT,
      new_phone TEXT,
      new_province TEXT,
      new_city TEXT,
      new_district TEXT,
      new_detail_address TEXT,
      changed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (order_id) REFERENCES orders(id),
      FOREIGN KEY (user_id) REFERENCES users(id)
    )
  `);

  await runQuery(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      shop_id INTEGER NOT NULL,
      order_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT,
      is_read INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (shop_id) REFERENCES shops(id),
      FOREIGN KEY (order_id) REFERENCES orders(id)
    )
  `);

  const orderAddressCols = await allQuery(`PRAGMA table_info(orders)`);
  const orderAddressColNames = orderAddressCols.map(c => c.name);
  
  try {
    if (!orderAddressColNames.includes('address_name')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_name TEXT`);
    }
    if (!orderAddressColNames.includes('address_phone')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_phone TEXT`);
    }
    if (!orderAddressColNames.includes('address_province')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_province TEXT`);
    }
    if (!orderAddressColNames.includes('address_city')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_city TEXT`);
    }
    if (!orderAddressColNames.includes('address_district')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_district TEXT`);
    }
    if (!orderAddressColNames.includes('address_detail')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_detail TEXT`);
    }
    if (!orderAddressColNames.includes('address_updated')) {
      await runQuery(`ALTER TABLE orders ADD COLUMN address_updated INTEGER DEFAULT 0`);
    }
  } catch (err) {
    console.log('检查orders地址字段时出错:', err);
  }

  const officialShop = await getQuery('SELECT * FROM shops WHERE id = 0');
  if (!officialShop) {
    const result = await runQuery(`
      INSERT INTO shops (id, name, description, owner_id, status)
      VALUES (0, '官方', '平台官方店铺', 0, 'active')
    `);
    await runQuery(`UPDATE products SET shop_id = 0 WHERE shop_id IS NULL OR shop_id = 0`);
    await runQuery(`UPDATE orders SET shop_id = 0 WHERE shop_id IS NULL OR shop_id = 0`);
  }

  const adminCheck = await getQuery('SELECT * FROM users WHERE username = ?', ['admin']);
  if (!adminCheck) {
    const hashedPassword = bcrypt.hashSync('admin123', 10);
    await runQuery(`
      INSERT INTO users (username, password, balance, is_admin, is_seller, shop_id)
      VALUES (?, ?, ?, ?, ?, ?)
    `, ['admin', hashedPassword, 0, 1, 1, 0]);
  } else {
    if (!adminCheck.is_seller || adminCheck.shop_id !== 0) {
      await runQuery(`
        UPDATE users SET is_seller = 1, shop_id = 0 WHERE username = ?
      `, ['admin']);
    }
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
