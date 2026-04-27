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

app.get('/api/products', async (req, res) => {
    try {
        const categoryId = req.query.category_id;
        let products;
        
        if (categoryId) {
            products = await allQuery(`
                SELECT p.*, c.name as category_name, c.id as category_id
                FROM products p
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.category_id = ?
                ORDER BY p.created_at DESC
            `, [categoryId]);
        } else {
            products = await allQuery(`
                SELECT p.*, c.name as category_name
                FROM products p
                LEFT JOIN categories c ON p.category_id = c.id
                ORDER BY p.created_at DESC
            `);
        }
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取商品列表失败' });
    }
});

app.get('/api/products/:id', async (req, res) => {
    try {
        const product = await getQuery(`
            SELECT p.*, c.name as category_name
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE p.id = ?
        `, [req.params.id]);
        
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
    const { name, image_url, stock, price, description, category_id } = req.body;
    
    if (!name || !price || price <= 0) {
        return res.status(400).json({ error: '商品名称和有效价格是必填项' });
    }

    try {
        let imagePath = image_url || '';
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        let categoryId = null;
        if (category_id && category_id !== '') {
            const category = await getQuery('SELECT * FROM categories WHERE id = ?', [category_id]);
            if (category) {
                categoryId = category.id;
            }
        }

        const result = await runQuery(`
            INSERT INTO products (name, image, stock, price, description, category_id)
            VALUES (?, ?, ?, ?, ?, ?)
        `, [name, imagePath, parseInt(stock) || 0, parseFloat(price), description || '', categoryId]);

        res.json({ success: true, product_id: result.lastID });
    } catch (error) {
        res.status(500).json({ error: '添加商品失败' });
    }
});

app.put('/api/products/:id', isAdmin, upload.single('image'), async (req, res) => {
    const { name, image_url, stock, price, description, category_id } = req.body;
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

        let categoryId = existingProduct.category_id;
        if (category_id !== undefined) {
            if (category_id === null || category_id === '') {
                categoryId = null;
            } else {
                const category = await getQuery('SELECT * FROM categories WHERE id = ?', [category_id]);
                if (category) {
                    categoryId = category.id;
                }
            }
        }

        await runQuery(`
            UPDATE products 
            SET name = ?, image = ?, stock = ?, price = ?, description = ?, category_id = ?
            WHERE id = ?
        `, [
            name !== undefined ? name : existingProduct.name,
            imagePath,
            stock !== undefined ? parseInt(stock) : existingProduct.stock,
            price !== undefined ? parseFloat(price) : existingProduct.price,
            description !== undefined ? description : existingProduct.description,
            categoryId,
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

app.get('/api/categories', async (req, res) => {
    try {
        const categories = await allQuery(`
            SELECT c.*, COUNT(p.id) as product_count 
            FROM categories c
            LEFT JOIN products p ON c.id = p.category_id
            GROUP BY c.id
            ORDER BY c.sort_order ASC, c.created_at ASC
        `);
        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: '获取分类列表失败' });
    }
});

app.get('/api/categories/:id', async (req, res) => {
    try {
        const category = await getQuery(`
            SELECT c.*, COUNT(p.id) as product_count 
            FROM categories c
            LEFT JOIN products p ON c.id = p.category_id
            WHERE c.id = ?
            GROUP BY c.id
        `, [req.params.id]);
        
        if (category) {
            res.json(category);
        } else {
            res.status(404).json({ error: '分类不存在' });
        }
    } catch (error) {
        res.status(500).json({ error: '获取分类信息失败' });
    }
});

app.post('/api/categories', isAdmin, async (req, res) => {
    const { name, description, sort_order } = req.body;
    
    if (!name || name.trim() === '') {
        return res.status(400).json({ error: '分类名称不能为空' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO categories (name, description, sort_order)
            VALUES (?, ?, ?)
        `, [name.trim(), description || '', parseInt(sort_order) || 0]);

        res.json({ success: true, category_id: result.lastID });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '分类名称已存在' });
        } else {
            res.status(500).json({ error: '创建分类失败' });
        }
    }
});

app.put('/api/categories/:id', isAdmin, async (req, res) => {
    const { name, description, sort_order } = req.body;
    const categoryId = req.params.id;

    try {
        const existingCategory = await getQuery('SELECT * FROM categories WHERE id = ?', [categoryId]);
        if (!existingCategory) {
            return res.status(404).json({ error: '分类不存在' });
        }

        await runQuery(`
            UPDATE categories 
            SET name = ?, description = ?, sort_order = ?
            WHERE id = ?
        `, [
            name !== undefined ? name : existingCategory.name,
            description !== undefined ? description : existingCategory.description,
            sort_order !== undefined ? parseInt(sort_order) : existingCategory.sort_order,
            categoryId
        ]);

        res.json({ success: true });
    } catch (error) {
        if (error.message.includes('UNIQUE constraint')) {
            res.status(400).json({ error: '分类名称已存在' });
        } else {
            res.status(500).json({ error: '更新分类失败' });
        }
    }
});

app.delete('/api/categories/:id', isAdmin, async (req, res) => {
    const categoryId = req.params.id;
    
    try {
        const productsInCategory = await getQuery(
            'SELECT COUNT(*) as count FROM products WHERE category_id = ?',
            [categoryId]
        );
        
        if (productsInCategory.count > 0) {
            return res.status(400).json({ 
                error: '该分类下还有商品，请先移除或删除这些商品',
                product_count: productsInCategory.count
            });
        }

        const result = await runQuery('DELETE FROM categories WHERE id = ?', [categoryId]);
        if (result.changes === 0) {
            return res.status(404).json({ error: '分类不存在' });
        }
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: '删除分类失败' });
    }
});

app.post('/api/preferences/record', isAuthenticated, async (req, res) => {
    const { product_id, duration } = req.body;
    
    if (!product_id) {
        return res.status(400).json({ error: '商品ID是必填项' });
    }

    const viewDuration = parseInt(duration) || 0;
    
    if (viewDuration < 30) {
        return res.json({ 
            success: true, 
            message: '浏览时长不足30秒，未记录偏好',
            recorded: false
        });
    }

    try {
        const product = await getQuery(`
            SELECT p.*, c.id as category_id
            FROM products p
            LEFT JOIN categories c ON p.category_id = c.id
            WHERE p.id = ?
        `, [product_id]);

        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        if (!product.category_id) {
            return res.json({ 
                success: true, 
                message: '商品未配置分类，无法记录偏好',
                recorded: false
            });
        }

        const existingPref = await getQuery(`
            SELECT * FROM user_preferences 
            WHERE user_id = ? AND category_id = ?
        `, [req.session.userId, product.category_id]);

        if (existingPref) {
            await runQuery(`
                UPDATE user_preferences 
                SET view_count = view_count + 1, 
                    total_duration = total_duration + ?,
                    last_viewed = CURRENT_TIMESTAMP
                WHERE user_id = ? AND category_id = ?
            `, [viewDuration, req.session.userId, product.category_id]);
        } else {
            await runQuery(`
                INSERT INTO user_preferences (user_id, category_id, view_count, total_duration)
                VALUES (?, ?, 1, ?)
            `, [req.session.userId, product.category_id, viewDuration]);
        }

        res.json({ 
            success: true, 
            message: '偏好已记录',
            recorded: true,
            category_id: product.category_id
        });
    } catch (error) {
        console.error('Record preference error:', error);
        res.status(500).json({ error: '记录偏好失败' });
    }
});

app.get('/api/recommendations', isAuthenticated, async (req, res) => {
    try {
        const userId = req.session.userId;
        const limit = parseInt(req.query.limit) || 20;

        await runQuery(`
            DELETE FROM user_dislikes 
            WHERE user_id = ? AND expires_at < CURRENT_TIMESTAMP
        `, [userId]);

        const userDislikes = await allQuery(`
            SELECT category_id FROM user_dislikes 
            WHERE user_id = ? AND expires_at >= CURRENT_TIMESTAMP
        `, [userId]);

        const dislikedCategoryIds = userDislikes.map(d => d.category_id);

        const userPreferences = await allQuery(`
            SELECT up.category_id, c.name as category_name,
                   up.view_count, up.total_duration,
                   (up.view_count * 10 + up.total_duration / 60) as preference_score
            FROM user_preferences up
            JOIN categories c ON up.category_id = c.id
            WHERE up.user_id = ?
            ORDER BY preference_score DESC, up.last_viewed DESC
        `, [userId]);

        const dislikedPlaceholders = dislikedCategoryIds.length > 0 
            ? dislikedCategoryIds.map(() => '?').join(',') 
            : '';

        let recommendedProducts = [];

        if (userPreferences.length > 0) {
            const preferredCategoryIds = userPreferences.map(p => p.category_id);
            const productsByCategory = {};

            for (const catId of preferredCategoryIds) {
                if (dislikedCategoryIds.includes(catId)) continue;

                let products;
                if (dislikedPlaceholders) {
                    products = await allQuery(`
                        SELECT p.*, c.name as category_name
                        FROM products p
                        JOIN categories c ON p.category_id = c.id
                        WHERE p.category_id = ? 
                          AND p.category_id NOT IN (${dislikedPlaceholders})
                          AND p.stock > 0
                        ORDER BY p.created_at DESC
                        LIMIT ?
                    `, [catId, ...dislikedCategoryIds, 10]);
                } else {
                    products = await allQuery(`
                        SELECT p.*, c.name as category_name
                        FROM products p
                        JOIN categories c ON p.category_id = c.id
                        WHERE p.category_id = ? AND p.stock > 0
                        ORDER BY p.created_at DESC
                        LIMIT ?
                    `, [catId, 10]);
                }
                productsByCategory[catId] = products;
            }

            let maxIndex = 0;
            Object.values(productsByCategory).forEach(products => {
                maxIndex = Math.max(maxIndex, products.length);
            });

            for (let i = 0; i < maxIndex && recommendedProducts.length < limit; i++) {
                for (const catId of preferredCategoryIds) {
                    if (dislikedCategoryIds.includes(catId)) continue;
                    const products = productsByCategory[catId] || [];
                    if (products[i] && recommendedProducts.length < limit) {
                        recommendedProducts.push(products[i]);
                    }
                }
            }
        }

        if (recommendedProducts.length < limit) {
            const existingProductIds = recommendedProducts.map(p => p.id);
            const remainingLimit = limit - recommendedProducts.length;
            
            let fallbackProducts;
            
            if (dislikedCategoryIds.length > 0) {
                const dislikedIds = dislikedCategoryIds.join(',');
                fallbackProducts = await allQuery(`
                    SELECT p.*, c.name as category_name
                    FROM products p
                    LEFT JOIN categories c ON p.category_id = c.id
                    WHERE p.stock > 0
                      AND (p.category_id IS NULL OR p.category_id NOT IN (${dislikedIds}))
                      AND p.id NOT IN (${existingProductIds.length > 0 ? existingProductIds.join(',') : '0'})
                    ORDER BY p.created_at DESC
                    LIMIT ?
                `, [remainingLimit]);
            } else {
                fallbackProducts = await allQuery(`
                    SELECT p.*, c.name as category_name
                    FROM products p
                    LEFT JOIN categories c ON p.category_id = c.id
                    WHERE p.stock > 0
                      AND p.id NOT IN (${existingProductIds.length > 0 ? existingProductIds.join(',') : '0'})
                    ORDER BY p.created_at DESC
                    LIMIT ?
                `, [remainingLimit]);
            }
            
            recommendedProducts = [...recommendedProducts, ...fallbackProducts];
        }

        res.json({
            success: true,
            products: recommendedProducts,
            has_preferences: userPreferences.length > 0,
            preferences: userPreferences.slice(0, 5),
            disliked_count: dislikedCategoryIds.length
        });
    } catch (error) {
        console.error('Get recommendations error:', error);
        res.status(500).json({ error: '获取推荐失败' });
    }
});

app.post('/api/dislikes', isAuthenticated, async (req, res) => {
    const { product_id, category_id } = req.body;
    
    let targetCategoryId = category_id;

    try {
        if (!targetCategoryId && product_id) {
            const product = await getQuery(`
                SELECT p.*, c.id as category_id
                FROM products p
                LEFT JOIN categories c ON p.category_id = c.id
                WHERE p.id = ?
            `, [product_id]);

            if (!product) {
                return res.status(404).json({ error: '商品不存在' });
            }

            targetCategoryId = product.category_id;
        }

        if (!targetCategoryId) {
            return res.status(400).json({ error: '无法确定商品分类' });
        }

        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

        const existingDislike = await getQuery(`
            SELECT * FROM user_dislikes 
            WHERE user_id = ? AND category_id = ?
        `, [req.session.userId, targetCategoryId]);

        if (existingDislike) {
            await runQuery(`
                UPDATE user_dislikes 
                SET expires_at = ?, created_at = CURRENT_TIMESTAMP
                WHERE user_id = ? AND category_id = ?
            `, [expiresAt, req.session.userId, targetCategoryId]);
        } else {
            await runQuery(`
                INSERT INTO user_dislikes (user_id, category_id, expires_at)
                VALUES (?, ?, ?)
            `, [req.session.userId, targetCategoryId, expiresAt]);
        }

        const category = await getQuery('SELECT * FROM categories WHERE id = ?', [targetCategoryId]);

        res.json({
            success: true,
            message: `已标记"${category?.name || '该分类'}"为不感兴趣，24小时内不再推荐`,
            category_id: targetCategoryId,
            category_name: category?.name,
            expires_at: expiresAt
        });
    } catch (error) {
        console.error('Add dislike error:', error);
        res.status(500).json({ error: '操作失败' });
    }
});

app.get('/api/dislikes', isAuthenticated, async (req, res) => {
    try {
        const dislikes = await allQuery(`
            SELECT ud.*, c.name as category_name
            FROM user_dislikes ud
            JOIN categories c ON ud.category_id = c.id
            WHERE ud.user_id = ? AND ud.expires_at >= CURRENT_TIMESTAMP
            ORDER BY ud.expires_at ASC
        `, [req.session.userId]);

        res.json({
            success: true,
            dislikes: dislikes
        });
    } catch (error) {
        res.status(500).json({ error: '获取不感兴趣列表失败' });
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

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
    console.log(`电商网站服务器运行在 http://localhost:${PORT}`);
    console.log('默认管理员账号: admin / admin123');
});
