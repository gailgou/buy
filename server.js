const express = require('express');
const session = require('express-session');
const bodyParser = require('body-parser');
const bcrypt = require('bcryptjs');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const { runQuery, getQuery, allQuery } = require('./database');

const app = express();
const PORT = 3000;

const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, `product-${uniqueSuffix}${ext}`);
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('只支持图片文件'));
        }
    }
});

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

app.use(session({
    secret: 'ecommerce-secret-key-2024',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

app.use(express.static(path.join(__dirname, 'public')));

function isAuthenticated(req, res, next) {
    if (req.session && req.session.userId) {
        return next();
    }
    res.status(401).json({ error: '请先登录' });
}

function isAdmin(req, res, next) {
    if (req.session && req.session.isAdmin) {
        return next();
    }
    res.status(403).json({ error: '需要管理员权限' });
}

app.post('/api/register', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: '用户名和密码不能为空' });
    }

    try {
        const hashedPassword = bcrypt.hashSync(password, 10);
        await runQuery(`
            INSERT INTO users (username, password, balance, is_admin)
            VALUES (?, ?, 0, 0)
        `, [username, hashedPassword]);

        res.json({ success: true, message: '注册成功' });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '用户名已存在' });
        } else {
            res.status(500).json({ error: '注册失败' });
        }
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    
    if (!username || !password) {
        return res.status(400).json({ error: '用户名和密码不能为空' });
    }

    try {
        const user = await getQuery('SELECT * FROM users WHERE username = ?', [username]);
        
        if (!user || !bcrypt.compareSync(password, user.password)) {
            return res.status(401).json({ error: '用户名或密码错误' });
        }

        req.session.userId = user.id;
        req.session.username = user.username;
        req.session.isAdmin = user.is_admin === 1;

        res.json({
            success: true,
            user: {
                id: user.id,
                username: user.username,
                balance: user.balance,
                is_admin: user.is_admin === 1
            }
        });
    } catch (error) {
        res.status(500).json({ error: '登录失败' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

app.get('/api/user', isAuthenticated, async (req, res) => {
    try {
        const user = await getQuery('SELECT id, username, balance, is_admin FROM users WHERE id = ?', [req.session.userId]);
        if (user) {
            res.json({
                ...user,
                is_admin: user.is_admin === 1
            });
        } else {
            res.status(404).json({ error: '用户不存在' });
        }
    } catch (error) {
        res.status(500).json({ error: '获取用户信息失败' });
    }
});

app.post('/api/recharge', isAuthenticated, async (req, res) => {
    const { amount } = req.body;
    
    if (!amount || amount <= 0) {
        return res.status(400).json({ error: '充值金额必须大于0' });
    }

    try {
        await runQuery('UPDATE users SET balance = balance + ? WHERE id = ?', [amount, req.session.userId]);
        const user = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
        res.json({ success: true, new_balance: user.balance });
    } catch (error) {
        res.status(500).json({ error: '充值失败' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [req.params.id]);
        if (product) {
            res.json(product);
        } else {
            res.status(404).json({ error: '商品不存在' });
        }
    } catch (error) {
        res.status(500).json({ error: '获取商品详情失败' });
    }
});

app.post('/api/products', isAdmin, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    
    if (!name || !price || price <= 0) {
        return res.status(400).json({ error: '商品名称和有效价格是必填项' });
    }

    try {
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description)
            VALUES (?, ?, ?, ?, ?)
        `, [name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '']);

        res.json({ success: true, product_id: result.lastID });
    } catch (error) {
        res.status(500).json({ error: '添加商品失败' });
    }
});

app.put('/api/products/:id', isAdmin, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description } = req.body;
    const productId = req.params.id;

    try {
        const existingProduct = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!existingProduct) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let imagePath = existingProduct.image;
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        } else if (image_url !== undefined) {
            imagePath = image_url;
        }

        await runQuery(`
            UPDATE products 
            SET name = ?, image = ?, stock = ?, price = ?, description = ?
            WHERE id = ?
        `, [
            name || existingProduct.name,
            imagePath,
            stock !== undefined ? parseInt(stock) : existingProduct.stock,
            price !== undefined ? parseFloat(price) : existingProduct.price,
            description !== undefined ? description : existingProduct.description,
            productId
        ]);

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '更新商品失败' });
    }
});

app.delete('/api/products/:id', isAdmin, async (req, res) => {
    const productId = req.params.id;
    
    try {
        const result = await runQuery('DELETE FROM products WHERE id = ?', [productId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '商品不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除商品失败' });
    }
});

app.get('/api/orders', isAuthenticated, async (req, res) => {
    try {
        const orders = await allQuery(`
            SELECT o.*, p.name as product_name, p.image as product_image, p.price as product_price
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.user_id = ?
            ORDER BY o.created_at DESC
        `, [req.session.userId]);

        res.json(orders);
    } catch (error) {
        res.status(500).json({ error: '获取订单列表失败' });
    }
});

app.post('/api/orders/create', isAuthenticated, async (req, res) => {
    const { product_id, quantity } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (product.stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const totalPrice = product.price * quantity;

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, quantity, total_price, status)
            VALUES (?, ?, ?, ?, 'unpaid')
        `, [req.session.userId, product_id, quantity, totalPrice]);

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [result.lastID]);

        res.json({ 
            success: true, 
            order: order
        });
    } catch (error) {
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/orders/:id/pay', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    
    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status === 'paid') {
            return res.status(400).json({ error: '订单已付款' });
        }

        if (order.product_stock < order.quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < order.total_price) {
            return res.status(400).json({ 
                error: '余额不足',
                required: order.total_price,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [order.total_price, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            await runQuery('UPDATE orders SET status = ? WHERE id = ?', ['paid', orderId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: orderId,
                new_balance: updatedUser.balance
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        res.status(500).json({ error: '付款失败' });
    }
});

app.post('/api/purchase', isAuthenticated, async (req, res) => {
    const { product_id, quantity } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (product.stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const totalPrice = product.price * quantity;
        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);

        if (user.balance < totalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: totalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, req.session.userId]);
            await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, product_id]);
            const result = await runQuery(`
                INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                VALUES (?, ?, ?, ?, 'paid')
            `, [req.session.userId, product_id, quantity, totalPrice]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_id: result.lastID,
                new_balance: updatedUser.balance
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        res.status(500).json({ error: '购买失败' });
    }
});

app.get('/api/cart', async (req, res) => {
    try {
        let cartItems;
        
        if (req.session && req.session.userId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image, p.price, p.stock
                FROM cart c
                JOIN products p ON c.product_id = p.id
                WHERE c.user_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image, p.price, p.stock
                FROM cart c
                JOIN products p ON c.product_id = p.id
                WHERE c.session_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.sessionId]);
        } else {
            cartItems = [];
        }

        const inStock = cartItems.filter(item => item.stock > 0);
        const outOfStock = cartItems.filter(item => item.stock <= 0);

        res.json({
            inStock,
            outOfStock,
            total: cartItems.length
        });
    } catch (error) {
        console.error('Get cart error:', error);
        res.status(500).json({ error: '获取购物车失败' });
    }
});

app.post('/api/cart/add', async (req, res) => {
    const { product_id, quantity } = req.body;
    const qty = parseInt(quantity) || 1;

    if (!product_id) {
        return res.status(400).json({ error: '商品ID不能为空' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (!req.session.sessionId) {
            req.session.sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        }

        let currentCartCount = 0;
        if (req.session && req.session.userId) {
            const countResult = await getQuery('SELECT COUNT(*) as count FROM cart WHERE user_id = ?', [req.session.userId]);
            currentCartCount = countResult.count;
        } else {
            const countResult = await getQuery('SELECT COUNT(*) as count FROM cart WHERE session_id = ?', [req.session.sessionId]);
            currentCartCount = countResult.count;
        }

        if (currentCartCount >= 10) {
            return res.status(400).json({ error: '购物车最多只能添加10个商品' });
        }

        if (req.session && req.session.userId) {
            const existingItem = await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ?', [req.session.userId, product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?', [qty, req.session.userId, product_id]);
            } else {
                await runQuery('INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.userId, product_id, qty]);
            }
        } else {
            const existingItem = await getQuery('SELECT * FROM cart WHERE session_id = ? AND product_id = ?', [req.session.sessionId, product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE session_id = ? AND product_id = ?', [qty, req.session.sessionId, product_id]);
            } else {
                await runQuery('INSERT INTO cart (session_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.sessionId, product_id, qty]);
            }
        }

        res.json({ success: true, message: '已添加到购物车' });
    } catch (error) {
        console.error('Add to cart error:', error);
        res.status(500).json({ error: '添加购物车失败' });
    }
});

app.put('/api/cart/update/:id', async (req, res) => {
    const { id } = req.params;
    const { quantity } = req.body;
    const qty = parseInt(quantity);

    if (!qty || qty < 1) {
        return res.status(400).json({ error: '数量必须大于0' });
    }

    try {
        let result;
        if (req.session && req.session.userId) {
            result = await runQuery('UPDATE cart SET quantity = ? WHERE id = ? AND user_id = ?', [qty, id, req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            result = await runQuery('UPDATE cart SET quantity = ? WHERE id = ? AND session_id = ?', [qty, id, req.session.sessionId]);
        } else {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        if (result.changes === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Update cart error:', error);
        res.status(500).json({ error: '更新购物车失败' });
    }
});

app.delete('/api/cart/remove/:id', async (req, res) => {
    const { id } = req.params;

    try {
        let result;
        if (req.session && req.session.userId) {
            result = await runQuery('DELETE FROM cart WHERE id = ? AND user_id = ?', [id, req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            result = await runQuery('DELETE FROM cart WHERE id = ? AND session_id = ?', [id, req.session.sessionId]);
        } else {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        if (result.changes === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Remove from cart error:', error);
        res.status(500).json({ error: '删除购物车失败' });
    }
});

app.delete('/api/cart/clear', async (req, res) => {
    try {
        if (req.session && req.session.userId) {
            await runQuery('DELETE FROM cart WHERE user_id = ?', [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            await runQuery('DELETE FROM cart WHERE session_id = ?', [req.session.sessionId]);
        }

        res.json({ success: true });
    } catch (error) {
        console.error('Clear cart error:', error);
        res.status(500).json({ error: '清空购物车失败' });
    }
});

app.post('/api/cart/merge', isAuthenticated, async (req, res) => {
    try {
        if (!req.session.sessionId) {
            return res.json({ success: true, merged: 0 });
        }

        const sessionCartItems = await allQuery('SELECT * FROM cart WHERE session_id = ?', [req.session.sessionId]);
        
        let mergedCount = 0;
        for (const item of sessionCartItems) {
            const existingItem = await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ?', [req.session.userId, item.product_id]);
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE user_id = ? AND product_id = ?', [item.quantity, req.session.userId, item.product_id]);
            } else {
                await runQuery('INSERT INTO cart (user_id, product_id, quantity) VALUES (?, ?, ?)', [req.session.userId, item.product_id, item.quantity]);
            }
            mergedCount++;
        }

        await runQuery('DELETE FROM cart WHERE session_id = ?', [req.session.sessionId]);

        res.json({ success: true, merged: mergedCount });
    } catch (error) {
        console.error('Merge cart error:', error);
        res.status(500).json({ error: '合并购物车失败' });
    }
});

app.post('/api/cart/checkout', isAuthenticated, async (req, res) => {
    const { item_ids } = req.body;

    if (!item_ids || !Array.isArray(item_ids) || item_ids.length === 0) {
        return res.status(400).json({ error: '请选择要结算的商品' });
    }

    try {
        const cartItems = await allQuery(`
            SELECT c.*, p.name, p.image, p.price, p.stock
            FROM cart c
            JOIN products p ON c.product_id = p.id
            WHERE c.id IN (${item_ids.map(() => '?').join(',')}) AND c.user_id = ?
        `, [...item_ids, req.session.userId]);

        if (cartItems.length === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        const outOfStockItems = cartItems.filter(item => item.stock <= 0);
        if (outOfStockItems.length > 0) {
            return res.status(400).json({ 
                error: '部分商品已无库存', 
                items: outOfStockItems.map(i => i.name) 
            });
        }

        const insufficientStock = cartItems.filter(item => item.quantity > item.stock);
        if (insufficientStock.length > 0) {
            return res.status(400).json({ 
                error: '部分商品库存不足', 
                items: insufficientStock.map(i => `${i.name} (当前库存: ${i.stock})`) 
            });
        }

        let totalPrice = 0;
        const orderDetails = [];

        for (const item of cartItems) {
            const itemTotal = item.price * item.quantity;
            totalPrice += itemTotal;
            orderDetails.push({
                product_id: item.product_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                quantity: item.quantity,
                total_price: itemTotal
            });
        }

        const user = await getQuery('SELECT * FROM users WHERE id = ?', [req.session.userId]);
        if (user.balance < totalPrice) {
            return res.status(400).json({ 
                error: '余额不足',
                required: totalPrice,
                current: user.balance
            });
        }

        await runQuery('BEGIN TRANSACTION');

        try {
            const orderIds = [];
            for (const item of cartItems) {
                const itemTotal = item.price * item.quantity;
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, quantity, total_price, status)
                    VALUES (?, ?, ?, ?, 'paid')
                `, [req.session.userId, item.product_id, item.quantity, itemTotal]);
                orderIds.push(result.lastID);

                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
            }

            await runQuery('UPDATE users SET balance = balance - ? WHERE id = ?', [totalPrice, req.session.userId]);

            const placeholders = item_ids.map(() => '?').join(',');
            await runQuery(`DELETE FROM cart WHERE id IN (${placeholders}) AND user_id = ?`, [...item_ids, req.session.userId]);

            await runQuery('COMMIT');

            const updatedUser = await getQuery('SELECT balance FROM users WHERE id = ?', [req.session.userId]);
            res.json({ 
                success: true, 
                order_ids: orderIds,
                total_price: totalPrice,
                new_balance: updatedUser.balance,
                details: orderDetails
            });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Cart checkout error:', error);
        res.status(500).json({ error: error.message || '结算失败' });
    }
});

async function getAllChildCategoryIds(categoryId, allCategories) {
    const ids = new Set([categoryId]);
    
    const getChildren = (parentId) => {
        const children = allCategories.filter(c => c.parent_id === parentId);
        for (const child of children) {
            ids.add(child.id);
            getChildren(child.id);
        }
    };
    
    getChildren(categoryId);
    return Array.from(ids);
}

async function calculateProductCountWithChildren(categoryId, allCategories) {
    const categoryIds = await getAllChildCategoryIds(categoryId, allCategories);
    
    const placeholders = categoryIds.map(() => '?').join(',');
    const result = await getQuery(`
        SELECT COUNT(DISTINCT product_id) as count 
        FROM product_categories 
        WHERE category_id IN (${placeholders})
    `, categoryIds);
    
    return result ? result.count : 0;
}

app.get('/api/categories', async (req, res) => {
    try {
        const { search, is_visible, include_products = 'false' } = req.query;
        
        let sql = `
            SELECT c.*, 
                   (SELECT COUNT(*) FROM product_categories pc WHERE pc.category_id = c.id) as product_count
            FROM categories c
            WHERE 1=1
        `;
        const params = [];

        if (search) {
            sql += ' AND c.name LIKE ?';
            params.push(`%${search}%`);
        }

        if (is_visible !== undefined) {
            sql += ' AND c.is_visible = ?';
            params.push(is_visible === 'true' || is_visible === '1' ? 1 : 0);
        }

        sql += ' ORDER BY c.sort_order ASC, c.created_at ASC';

        const categories = await allQuery(sql, params);

        for (const category of categories) {
            category.total_product_count = await calculateProductCountWithChildren(category.id, categories);
        }

        if (include_products === 'true') {
            for (const category of categories) {
                const products = await allQuery(`
                    SELECT p.*
                    FROM products p
                    JOIN product_categories pc ON p.id = pc.product_id
                    WHERE pc.category_id = ?
                    ORDER BY p.created_at DESC
                `, [category.id]);
                category.products = products;
            }
        }

        const buildTree = (items, parentId = 0) => {
            const result = [];
            for (const item of items) {
                if (item.parent_id === parentId) {
                    const children = buildTree(items, item.id);
                    if (children.length > 0) {
                        item.children = children;
                    }
                    result.push(item);
                }
            }
            return result;
        };

        const categoryTree = buildTree(categories);

        res.json({
            flat: categories,
            tree: categoryTree
        });
    } catch (error) {
        console.error('Get categories error:', error);
        res.status(500).json({ error: '获取分类列表失败' });
    }
});

app.get('/api/categories/:id', async (req, res) => {
    try {
        const category = await getQuery(`
            SELECT c.*, 
                   (SELECT COUNT(*) FROM product_categories pc WHERE pc.category_id = c.id) as product_count
            FROM categories c
            WHERE c.id = ?
        `, [req.params.id]);

        if (!category) {
            return res.status(404).json({ error: '分类不存在' });
        }

        const products = await allQuery(`
            SELECT p.*
            FROM products p
            JOIN product_categories pc ON p.id = pc.product_id
            WHERE pc.category_id = ?
            ORDER BY p.created_at DESC
        `, [category.id]);

        category.products = products;

        res.json(category);
    } catch (error) {
        console.error('Get category error:', error);
        res.status(500).json({ error: '获取分类详情失败' });
    }
});

app.post('/api/categories', isAdmin, async (req, res) => {
    try {
        const { parent_id = 0, name, sort_order = 0, is_visible = 1 } = req.body;

        if (!name || name.trim() === '') {
            return res.status(400).json({ error: '分类名称不能为空' });
        }

        if (parent_id > 0) {
            const parentCategory = await getQuery('SELECT * FROM categories WHERE id = ?', [parent_id]);
            if (!parentCategory) {
                return res.status(400).json({ error: '父分类不存在' });
            }
        }

        const result = await runQuery(`
            INSERT INTO categories (parent_id, name, sort_order, is_visible)
            VALUES (?, ?, ?, ?)
        `, [parent_id, name.trim(), parseInt(sort_order) || 0, is_visible ? 1 : 0]);

        res.json({
            success: true,
            category_id: result.lastID,
            message: '分类创建成功'
        });
    } catch (error) {
        console.error('Create category error:', error);
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '分类名称已存在' });
        } else {
            res.status(500).json({ error: '创建分类失败' });
        }
    }
});

app.put('/api/categories/:id', isAdmin, async (req, res) => {
    try {
        const categoryId = req.params.id;
        const { parent_id, name, sort_order, is_visible } = req.body;

        const existingCategory = await getQuery('SELECT * FROM categories WHERE id = ?', [categoryId]);
        if (!existingCategory) {
            return res.status(404).json({ error: '分类不存在' });
        }

        if (parent_id !== undefined && parseInt(parent_id) > 0) {
            if (parseInt(parent_id) === parseInt(categoryId)) {
                return res.status(400).json({ error: '不能将自己设置为父分类' });
            }
            const parentCategory = await getQuery('SELECT * FROM categories WHERE id = ?', [parent_id]);
            if (!parentCategory) {
                return res.status(400).json({ error: '父分类不存在' });
            }
        }

        const updateFields = [];
        const updateValues = [];

        if (parent_id !== undefined) {
            updateFields.push('parent_id = ?');
            updateValues.push(parseInt(parent_id) || 0);
        }
        if (name !== undefined && name.trim() !== '') {
            updateFields.push('name = ?');
            updateValues.push(name.trim());
        }
        if (sort_order !== undefined) {
            updateFields.push('sort_order = ?');
            updateValues.push(parseInt(sort_order) || 0);
        }
        if (is_visible !== undefined) {
            updateFields.push('is_visible = ?');
            updateValues.push(is_visible ? 1 : 0);
        }

        if (updateFields.length === 0) {
            return res.status(400).json({ error: '没有需要更新的字段' });
        }

        updateValues.push(categoryId);

        await runQuery(`
            UPDATE categories SET ${updateFields.join(', ')}
            WHERE id = ?
        `, updateValues);

        res.json({
            success: true,
            message: '分类更新成功'
        });
    } catch (error) {
        console.error('Update category error:', error);
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '分类名称已存在' });
        } else {
            res.status(500).json({ error: '更新分类失败' });
        }
    }
});

app.delete('/api/categories/:id', isAdmin, async (req, res) => {
    try {
        const categoryId = req.params.id;

        const category = await getQuery('SELECT * FROM categories WHERE id = ?', [categoryId]);
        if (!category) {
            return res.status(404).json({ error: '分类不存在' });
        }

        const childCategories = await allQuery('SELECT * FROM categories WHERE parent_id = ?', [categoryId]);
        if (childCategories.length > 0) {
            return res.status(400).json({ 
                error: '请先删除或转移子分类',
                child_count: childCategories.length
            });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            await runQuery('DELETE FROM product_categories WHERE category_id = ?', [categoryId]);
            await runQuery('DELETE FROM categories WHERE id = ?', [categoryId]);
            await runQuery('COMMIT');
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }

        res.json({
            success: true,
            message: '分类删除成功'
        });
    } catch (error) {
        console.error('Delete category error:', error);
        res.status(500).json({ error: '删除分类失败' });
    }
});

app.get('/api/products/:id/categories', async (req, res) => {
    try {
        const productId = req.params.id;

        const product = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const categories = await allQuery(`
            SELECT c.*
            FROM categories c
            JOIN product_categories pc ON c.id = pc.category_id
            WHERE pc.product_id = ?
            ORDER BY c.sort_order ASC
        `, [productId]);

        res.json(categories);
    } catch (error) {
        console.error('Get product categories error:', error);
        res.status(500).json({ error: '获取商品分类失败' });
    }
});

app.post('/api/products/:id/categories', isAdmin, async (req, res) => {
    try {
        const productId = req.params.id;
        const { category_ids } = req.body;

        if (!category_ids || !Array.isArray(category_ids) || category_ids.length === 0) {
            return res.status(400).json({ error: '请选择分类' });
        }

        const product = await getQuery('SELECT * FROM products WHERE id = ?', [productId]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        const validCategories = await allQuery(
            `SELECT id FROM categories WHERE id IN (${category_ids.map(() => '?').join(',')})`,
            category_ids
        );

        if (validCategories.length !== category_ids.length) {
            return res.status(400).json({ error: '部分分类不存在' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            for (const categoryId of category_ids) {
                await runQuery(`
                    INSERT OR IGNORE INTO product_categories (product_id, category_id)
                    VALUES (?, ?)
                `, [productId, categoryId]);
            }
            await runQuery('COMMIT');
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }

        res.json({
            success: true,
            message: '分类关联成功'
        });
    } catch (error) {
        console.error('Add product categories error:', error);
        res.status(500).json({ error: '关联分类失败' });
    }
});

app.delete('/api/products/:id/categories/:category_id', isAdmin, async (req, res) => {
    try {
        const productId = req.params.id;
        const categoryId = req.params.category_id;

        const result = await runQuery(`
            DELETE FROM product_categories 
            WHERE product_id = ? AND category_id = ?
        `, [productId, categoryId]);

        if (result.changes === 0) {
            return res.status(404).json({ error: '关联不存在' });
        }

        res.json({
            success: true,
            message: '已移除分类关联'
        });
    } catch (error) {
        console.error('Remove product category error:', error);
        res.status(500).json({ error: '移除分类关联失败' });
    }
});

app.put('/api/categories/batch/reorder', isAdmin, async (req, res) => {
    try {
        const { orders } = req.body;

        if (!orders || !Array.isArray(orders) || orders.length === 0) {
            return res.status(400).json({ error: '排序数据为空' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            for (const item of orders) {
                const { id, sort_order, parent_id } = item;
                
                const updateFields = ['sort_order = ?'];
                const updateValues = [parseInt(sort_order) || 0];
                
                if (parent_id !== undefined) {
                    updateFields.push('parent_id = ?');
                    updateValues.push(parseInt(parent_id) || 0);
                }
                
                updateValues.push(id);
                
                await runQuery(`
                    UPDATE categories SET ${updateFields.join(', ')}
                    WHERE id = ?
                `, updateValues);
            }
            
            await runQuery('COMMIT');
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }

        res.json({
            success: true,
            message: '排序更新成功',
            count: orders.length
        });
    } catch (error) {
        console.error('Reorder categories error:', error);
        res.status(500).json({ error: '排序更新失败' });
    }
});

app.post('/api/categories/:id/products/batch', isAdmin, async (req, res) => {
    try {
        const categoryId = req.params.id;
        const { product_ids } = req.body;

        if (!product_ids || !Array.isArray(product_ids) || product_ids.length === 0) {
            return res.status(400).json({ error: '请选择商品' });
        }

        const category = await getQuery('SELECT * FROM categories WHERE id = ?', [categoryId]);
        if (!category) {
            return res.status(404).json({ error: '分类不存在' });
        }

        const validProducts = await allQuery(
            `SELECT id FROM products WHERE id IN (${product_ids.map(() => '?').join(',')})`,
            product_ids
        );

        if (validProducts.length !== product_ids.length) {
            return res.status(400).json({ error: '部分商品不存在' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            for (const productId of product_ids) {
                await runQuery(`
                    INSERT OR IGNORE INTO product_categories (product_id, category_id)
                    VALUES (?, ?)
                `, [productId, categoryId]);
            }
            await runQuery('COMMIT');
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }

        res.json({
            success: true,
            message: `已批量关联 ${product_ids.length} 个商品到分类`,
            count: product_ids.length
        });
    } catch (error) {
        console.error('Batch add products to category error:', error);
        res.status(500).json({ error: '批量关联失败' });
    }
});

app.delete('/api/categories/:id/products/batch', isAdmin, async (req, res) => {
    try {
        const categoryId = req.params.id;
        const { product_ids } = req.body;

        if (!product_ids || !Array.isArray(product_ids) || product_ids.length === 0) {
            return res.status(400).json({ error: '请选择商品' });
        }

        const placeholders = product_ids.map(() => '?').join(',');
        const result = await runQuery(`
            DELETE FROM product_categories 
            WHERE category_id = ? AND product_id IN (${placeholders})
        `, [categoryId, ...product_ids]);

        res.json({
            success: true,
            message: `已移除 ${result.changes} 个商品的分类关联`,
            count: result.changes
        });
    } catch (error) {
        console.error('Batch remove products from category error:', error);
        res.status(500).json({ error: '批量移除失败' });
    }
});

app.get('/api/categories/:id/products', async (req, res) => {
    try {
        const categoryId = req.params.id;
        const { include_subcategories = 'false' } = req.query;

        const category = await getQuery('SELECT * FROM categories WHERE id = ?', [categoryId]);
        if (!category) {
            return res.status(404).json({ error: '分类不存在' });
        }

        let productIds = new Set();

        if (include_subcategories === 'true') {
            const getAllChildIds = async (parentId) => {
                const children = await allQuery('SELECT id FROM categories WHERE parent_id = ?', [parentId]);
                for (const child of children) {
                    productIds.add(child.id);
                    await getAllChildIds(child.id);
                }
            };
            productIds.add(parseInt(categoryId));
            await getAllChildIds(parseInt(categoryId));
        } else {
            productIds.add(parseInt(categoryId));
        }

        const categoryIdList = Array.from(productIds);
        const placeholders = categoryIdList.map(() => '?').join(',');

        const products = await allQuery(`
            SELECT DISTINCT p.*
            FROM products p
            JOIN product_categories pc ON p.id = pc.product_id
            WHERE pc.category_id IN (${placeholders})
            ORDER BY p.created_at DESC
        `, categoryIdList);

        res.json(products);
    } catch (error) {
        console.error('Get category products error:', error);
        res.status(500).json({ error: '获取分类商品失败' });
    }
});

app.get('/api/products', async (req, res) => {
    try {
        const { category_id, include_subcategories = 'false' } = req.query;

        if (!category_id) {
            const products = await allQuery('SELECT * FROM products ORDER BY created_at DESC');
            res.json(products);
            return;
        }

        const category = await getQuery('SELECT * FROM categories WHERE id = ?', [category_id]);
        if (!category) {
            return res.status(404).json({ error: '分类不存在' });
        }

        let categoryIds = new Set();

        if (include_subcategories === 'true') {
            const getAllChildIds = async (parentId) => {
                const children = await allQuery('SELECT id FROM categories WHERE parent_id = ?', [parentId]);
                for (const child of children) {
                    categoryIds.add(child.id);
                    await getAllChildIds(child.id);
                }
            };
            categoryIds.add(parseInt(category_id));
            await getAllChildIds(parseInt(category_id));
        } else {
            categoryIds.add(parseInt(category_id));
        }

        const categoryIdList = Array.from(categoryIds);
        const placeholders = categoryIdList.map(() => '?').join(',');

        const products = await allQuery(`
            SELECT DISTINCT p.*
            FROM products p
            JOIN product_categories pc ON p.id = pc.product_id
            WHERE pc.category_id IN (${placeholders})
            ORDER BY p.created_at DESC
        `, categoryIdList);

        res.json(products);
    } catch (error) {
        console.error('Get products error:', error);
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
