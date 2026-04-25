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
        const products = await allQuery('SELECT * FROM products ORDER BY created_at DESC');
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: '获取商品列表失败' });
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

app.get('/api/products/:id/specs', async (req, res) => {
    const productId = req.params.id;
    
    try {
        const categories = await allQuery(`
            SELECT * FROM spec_categories 
            WHERE product_id = ? 
            ORDER BY sort_order ASC
        `, [productId]);

        const specs = [];
        for (const category of categories) {
            const options = await allQuery(`
                SELECT * FROM spec_options 
                WHERE category_id = ? 
                ORDER BY sort_order ASC
            `, [category.id]);
            
            specs.push({
                ...category,
                options: options
            });
        }

        const skus = await allQuery(`
            SELECT ps.*, 
                   json_group_array(
                       json_object(
                           'category_id', ssv.category_id,
                           'option_id', ssv.option_id,
                           'option_name', ssv.option_name
                       )
                   ) as spec_values
            FROM product_skus ps
            LEFT JOIN sku_spec_values ssv ON ps.id = ssv.sku_id
            WHERE ps.product_id = ?
            GROUP BY ps.id
        `, [productId]);

        const parsedSkus = skus.map(sku => ({
            ...sku,
            spec_values: JSON.parse(sku.spec_values).filter(v => v.category_id !== null)
        }));

        res.json({
            categories: specs,
            skus: parsedSkus
        });
    } catch (error) {
        console.error('Get specs error:', error);
        res.status(500).json({ error: '获取规格信息失败' });
    }
});

app.post('/api/spec-categories', isAdmin, async (req, res) => {
    const { product_id, name, sort_order } = req.body;
    
    if (!product_id || !name) {
        return res.status(400).json({ error: '商品ID和类目名称是必填项' });
    }

    try {
        const result = await runQuery(`
            INSERT INTO spec_categories (product_id, name, sort_order)
            VALUES (?, ?, ?)
        `, [product_id, name, sort_order || 0]);

        await runQuery('UPDATE products SET has_specs = 1 WHERE id = ?', [product_id]);

        res.json({ success: true, category_id: result.lastID });
    } catch (error) {
        console.error('Add spec category error:', error);
        res.status(500).json({ error: '添加规格类目失败' });
    }
});

app.put('/api/spec-categories/:id', isAdmin, async (req, res) => {
    const categoryId = req.params.id;
    const { name, sort_order } = req.body;
    
    try {
        const existingCategory = await getQuery(
            'SELECT * FROM spec_categories WHERE id = ?', 
            [categoryId]
        );
        
        if (!existingCategory) {
            return res.status(404).json({ error: '规格类目不存在' });
        }

        await runQuery(`
            UPDATE spec_categories 
            SET name = ?, sort_order = ?
            WHERE id = ?
        `, [
            name || existingCategory.name,
            sort_order !== undefined ? sort_order : existingCategory.sort_order,
            categoryId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update spec category error:', error);
        res.status(500).json({ error: '更新规格类目失败' });
    }
});

app.delete('/api/spec-categories/:id', isAdmin, async (req, res) => {
    const categoryId = req.params.id;
    
    try {
        const category = await getQuery(
            'SELECT * FROM spec_categories WHERE id = ?', 
            [categoryId]
        );
        
        if (!category) {
            return res.status(404).json({ error: '规格类目不存在' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            await runQuery('DELETE FROM spec_options WHERE category_id = ?', [categoryId]);
            await runQuery('DELETE FROM sku_spec_values WHERE category_id = ?', [categoryId]);
            await runQuery('DELETE FROM spec_categories WHERE id = ?', [categoryId]);

            const remainingCategories = await getQuery(
                'SELECT COUNT(*) as count FROM spec_categories WHERE product_id = ?',
                [category.product_id]
            );

            if (remainingCategories.count === 0) {
                await runQuery('UPDATE products SET has_specs = 0 WHERE id = ?', [category.product_id]);
            }

            await runQuery('COMMIT');
            res.json({ success: true });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Delete spec category error:', error);
        res.status(500).json({ error: '删除规格类目失败' });
    }
});

app.post('/api/spec-options', isAdmin, upload.single('image'), async (req, res) => {
    const { category_id, name, sort_order, image_url } = req.body;
    
    if (!category_id || !name) {
        return res.status(400).json({ error: '类目ID和选项名称是必填项' });
    }

    try {
        let imagePath = image_url || null;
        if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        }

        const result = await runQuery(`
            INSERT INTO spec_options (category_id, name, image, sort_order)
            VALUES (?, ?, ?, ?)
        `, [category_id, name, imagePath, sort_order || 0]);

        res.json({ success: true, option_id: result.lastID });
    } catch (error) {
        console.error('Add spec option error:', error);
        res.status(500).json({ error: '添加规格选项失败' });
    }
});

app.put('/api/spec-options/:id', isAdmin, upload.single('image'), async (req, res) => {
    const optionId = req.params.id;
    const { name, sort_order, image_url, clear_image } = req.body;
    
    try {
        const existingOption = await getQuery(
            'SELECT * FROM spec_options WHERE id = ?', 
            [optionId]
        );
        
        if (!existingOption) {
            return res.status(404).json({ error: '规格选项不存在' });
        }

        let imagePath = existingOption.image;
        if (clear_image === 'true' || clear_image === true) {
            imagePath = null;
        } else if (req.file) {
            imagePath = `/uploads/${req.file.filename}`;
        } else if (image_url !== undefined) {
            imagePath = image_url || null;
        }

        await runQuery(`
            UPDATE spec_options 
            SET name = ?, image = ?, sort_order = ?
            WHERE id = ?
        `, [
            name || existingOption.name,
            imagePath,
            sort_order !== undefined ? sort_order : existingOption.sort_order,
            optionId
        ]);

        res.json({ success: true });
    } catch (error) {
        console.error('Update spec option error:', error);
        res.status(500).json({ error: '更新规格选项失败' });
    }
});

app.delete('/api/spec-options/:id', isAdmin, async (req, res) => {
    const optionId = req.params.id;
    
    try {
        const option = await getQuery(
            'SELECT * FROM spec_options WHERE id = ?', 
            [optionId]
        );
        
        if (!option) {
            return res.status(404).json({ error: '规格选项不存在' });
        }

        await runQuery('BEGIN TRANSACTION');
        
        try {
            const affectedSkus = await allQuery(`
                SELECT DISTINCT sku_id FROM sku_spec_values WHERE option_id = ?
            `, [optionId]);

            for (const sku of affectedSkus) {
                await runQuery('DELETE FROM product_skus WHERE id = ?', [sku.sku_id]);
            }

            await runQuery('DELETE FROM sku_spec_values WHERE option_id = ?', [optionId]);
            await runQuery('DELETE FROM spec_options WHERE id = ?', [optionId]);

            await runQuery('COMMIT');
            res.json({ success: true });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Delete spec option error:', error);
        res.status(500).json({ error: '删除规格选项失败' });
    }
});

app.post('/api/skus/batch', isAdmin, upload.array('images', 50), async (req, res) => {
    const { product_id, skus } = req.body;
    
    if (!product_id) {
        return res.status(400).json({ error: '商品ID是必填项' });
    }

    try {
        await runQuery('BEGIN TRANSACTION');
        
        try {
            await runQuery('DELETE FROM sku_spec_values WHERE sku_id IN (SELECT id FROM product_skus WHERE product_id = ?)', [product_id]);
            await runQuery('DELETE FROM product_skus WHERE product_id = ?', [product_id]);

            let parsedSkus = [];
            if (typeof skus === 'string') {
                parsedSkus = JSON.parse(skus);
            } else if (Array.isArray(skus)) {
                parsedSkus = skus;
            }

            const files = req.files || [];
            const fileMap = {};
            files.forEach(file => {
                if (file.fieldname.startsWith('sku_image_')) {
                    const index = parseInt(file.fieldname.replace('sku_image_', ''));
                    fileMap[index] = `/uploads/${file.filename}`;
                }
            });

            for (let i = 0; i < parsedSkus.length; i++) {
                const sku = parsedSkus[i];
                const specCombination = JSON.stringify(sku.spec_values || {});
                
                let imagePath = sku.image || null;
                if (fileMap[i] !== undefined) {
                    imagePath = fileMap[i];
                }

                const result = await runQuery(`
                    INSERT INTO product_skus (product_id, spec_combination, price, original_price, stock, image)
                    VALUES (?, ?, ?, ?, ?, ?)
                `, [
                    product_id,
                    specCombination,
                    parseFloat(sku.price) || 0,
                    sku.original_price !== undefined ? parseFloat(sku.original_price) : null,
                    parseInt(sku.stock) || 0,
                    imagePath
                ]);

                const skuId = result.lastID;
                
                if (sku.spec_values && Array.isArray(sku.spec_values)) {
                    for (const specValue of sku.spec_values) {
                        await runQuery(`
                            INSERT INTO sku_spec_values (sku_id, category_id, option_id, option_name)
                            VALUES (?, ?, ?, ?)
                        `, [skuId, specValue.category_id, specValue.option_id, specValue.option_name]);
                    }
                }
            }

            await runQuery('COMMIT');
            res.json({ success: true, count: parsedSkus.length });
        } catch (error) {
            await runQuery('ROLLBACK');
            throw error;
        }
    } catch (error) {
        console.error('Batch save skus error:', error);
        res.status(500).json({ error: '保存SKU失败' });
    }
});

app.get('/api/skus/check', async (req, res) => {
    const { product_id, spec_values } = req.query;
    
    if (!product_id || !spec_values) {
        return res.status(400).json({ error: '商品ID和规格值是必填项' });
    }

    try {
        const specs = typeof spec_values === 'string' ? JSON.parse(spec_values) : spec_values;
        
        const optionIds = specs.map(s => s.option_id).sort().join(',');
        
        const skus = await allQuery(`
            SELECT ps.*, 
                   (SELECT GROUP_CONCAT(ssv.option_id ORDER BY ssv.option_id) 
                    FROM sku_spec_values ssv 
                    WHERE ssv.sku_id = ps.id) as option_ids
            FROM product_skus ps
            WHERE ps.product_id = ?
        `, [product_id]);

        const matchedSku = skus.find(sku => sku.option_ids === optionIds);
        
        if (matchedSku) {
            res.json({
                exists: true,
                sku: {
                    id: matchedSku.id,
                    price: matchedSku.price,
                    original_price: matchedSku.original_price,
                    stock: matchedSku.stock,
                    image: matchedSku.image
                }
            });
        } else {
            res.json({ exists: false });
        }
    } catch (error) {
        console.error('Check sku error:', error);
        res.status(500).json({ error: '检查SKU失败' });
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
    const { product_id, quantity, sku_id, spec_text, spec_image } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let sku = null;
        let price = product.price;
        let stock = product.stock;

        if (sku_id) {
            sku = await getQuery('SELECT * FROM product_skus WHERE id = ? AND product_id = ?', [sku_id, product_id]);
            if (!sku) {
                return res.status(404).json({ error: '规格不存在' });
            }
            price = sku.price;
            stock = sku.stock;
        }

        if (stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const totalPrice = price * quantity;

        const result = await runQuery(`
            INSERT INTO orders (user_id, product_id, sku_id, quantity, total_price, status, spec_text, spec_image)
            VALUES (?, ?, ?, ?, ?, 'unpaid', ?, ?)
        `, [req.session.userId, product_id, sku_id || null, quantity, totalPrice, spec_text || null, spec_image || null]);

        const order = await getQuery('SELECT * FROM orders WHERE id = ?', [result.lastID]);

        res.json({ 
            success: true, 
            order: order
        });
    } catch (error) {
        console.error('Create order error:', error);
        res.status(500).json({ error: '创建订单失败' });
    }
});

app.post('/api/orders/:id/pay', isAuthenticated, async (req, res) => {
    const orderId = req.params.id;
    
    try {
        const order = await getQuery(`
            SELECT o.*, p.stock as product_stock, ps.stock as sku_stock
            FROM orders o
            JOIN products p ON o.product_id = p.id
            LEFT JOIN product_skus ps ON o.sku_id = ps.id
            WHERE o.id = ? AND o.user_id = ?
        `, [orderId, req.session.userId]);

        if (!order) {
            return res.status(404).json({ error: '订单不存在' });
        }

        if (order.status === 'paid') {
            return res.status(400).json({ error: '订单已付款' });
        }

        const stock = order.sku_id ? order.sku_stock : order.product_stock;
        if (stock < order.quantity) {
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
            
            if (order.sku_id) {
                await runQuery('UPDATE product_skus SET stock = stock - ? WHERE id = ?', [order.quantity, order.sku_id]);
            } else {
                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [order.quantity, order.product_id]);
            }
            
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
        console.error('Pay order error:', error);
        res.status(500).json({ error: '付款失败' });
    }
});

app.post('/api/purchase', isAuthenticated, async (req, res) => {
    const { product_id, quantity, sku_id, spec_text, spec_image } = req.body;
    
    if (!product_id || !quantity || quantity <= 0) {
        return res.status(400).json({ error: '商品ID和数量是必填项' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let sku = null;
        let price = product.price;
        let stock = product.stock;

        if (sku_id) {
            sku = await getQuery('SELECT * FROM product_skus WHERE id = ? AND product_id = ?', [sku_id, product_id]);
            if (!sku) {
                return res.status(404).json({ error: '规格不存在' });
            }
            price = sku.price;
            stock = sku.stock;
        }

        if (stock < quantity) {
            return res.status(400).json({ error: '库存不足' });
        }

        const totalPrice = price * quantity;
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
            
            if (sku_id) {
                await runQuery('UPDATE product_skus SET stock = stock - ? WHERE id = ?', [quantity, sku_id]);
            } else {
                await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [quantity, product_id]);
            }
            
            const result = await runQuery(`
                INSERT INTO orders (user_id, product_id, sku_id, quantity, total_price, status, spec_text, spec_image)
                VALUES (?, ?, ?, ?, ?, 'paid', ?, ?)
            `, [req.session.userId, product_id, sku_id || null, quantity, totalPrice, spec_text || null, spec_image || null]);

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
        console.error('Purchase error:', error);
        res.status(500).json({ error: '购买失败' });
    }
});

app.get('/api/cart', async (req, res) => {
    try {
        let cartItems;
        
        if (req.session && req.session.userId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image as product_image, p.price as product_price, p.stock as product_stock,
                       ps.price as sku_price, ps.stock as sku_stock, ps.image as sku_image
                FROM cart c
                JOIN products p ON c.product_id = p.id
                LEFT JOIN product_skus ps ON c.sku_id = ps.id
                WHERE c.user_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.userId]);
        } else if (req.session && req.session.sessionId) {
            cartItems = await allQuery(`
                SELECT c.*, p.name, p.image as product_image, p.price as product_price, p.stock as product_stock,
                       ps.price as sku_price, ps.stock as sku_stock, ps.image as sku_image
                FROM cart c
                JOIN products p ON c.product_id = p.id
                LEFT JOIN product_skus ps ON c.sku_id = ps.id
                WHERE c.session_id = ?
                ORDER BY c.created_at DESC
            `, [req.session.sessionId]);
        } else {
            cartItems = [];
        }

        const processedItems = cartItems.map(item => ({
            ...item,
            image: item.sku_id ? (item.spec_image || item.sku_image || item.product_image) : item.product_image,
            price: item.sku_id ? (item.sku_price || item.product_price) : item.product_price,
            stock: item.sku_id ? (item.sku_stock !== null ? item.sku_stock : item.product_stock) : item.product_stock
        }));

        const inStock = processedItems.filter(item => item.stock > 0);
        const outOfStock = processedItems.filter(item => item.stock <= 0);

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
    const { product_id, quantity, sku_id, spec_text, spec_image } = req.body;
    const qty = parseInt(quantity) || 1;

    if (!product_id) {
        return res.status(400).json({ error: '商品ID不能为空' });
    }

    try {
        const product = await getQuery('SELECT * FROM products WHERE id = ?', [product_id]);
        if (!product) {
            return res.status(404).json({ error: '商品不存在' });
        }

        let sku = null;
        if (sku_id) {
            sku = await getQuery('SELECT * FROM product_skus WHERE id = ? AND product_id = ?', [sku_id, product_id]);
            if (!sku) {
                return res.status(404).json({ error: '规格不存在' });
            }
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

        const skuIdValue = sku_id || null;

        if (req.session && req.session.userId) {
            const existingItem = sku_id 
                ? await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ? AND sku_id = ?', [req.session.userId, product_id, sku_id])
                : await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ? AND sku_id IS NULL', [req.session.userId, product_id]);
            
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE id = ?', [qty, existingItem.id]);
            } else {
                await runQuery(
                    'INSERT INTO cart (user_id, product_id, sku_id, quantity, spec_text, spec_image) VALUES (?, ?, ?, ?, ?, ?)',
                    [req.session.userId, product_id, skuIdValue, qty, spec_text || null, spec_image || null]
                );
            }
        } else {
            const existingItem = sku_id
                ? await getQuery('SELECT * FROM cart WHERE session_id = ? AND product_id = ? AND sku_id = ?', [req.session.sessionId, product_id, sku_id])
                : await getQuery('SELECT * FROM cart WHERE session_id = ? AND product_id = ? AND sku_id IS NULL', [req.session.sessionId, product_id]);
            
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE id = ?', [qty, existingItem.id]);
            } else {
                await runQuery(
                    'INSERT INTO cart (session_id, product_id, sku_id, quantity, spec_text, spec_image) VALUES (?, ?, ?, ?, ?, ?)',
                    [req.session.sessionId, product_id, skuIdValue, qty, spec_text || null, spec_image || null]
                );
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
            const existingItem = item.sku_id
                ? await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ? AND sku_id = ?', [req.session.userId, item.product_id, item.sku_id])
                : await getQuery('SELECT * FROM cart WHERE user_id = ? AND product_id = ? AND sku_id IS NULL', [req.session.userId, item.product_id]);
            
            if (existingItem) {
                await runQuery('UPDATE cart SET quantity = quantity + ? WHERE id = ?', [item.quantity, existingItem.id]);
            } else {
                await runQuery(
                    'INSERT INTO cart (user_id, product_id, sku_id, quantity, spec_text, spec_image) VALUES (?, ?, ?, ?, ?, ?)',
                    [req.session.userId, item.product_id, item.sku_id, item.quantity, item.spec_text, item.spec_image]
                );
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
            SELECT c.*, p.name, p.image as product_image, p.price as product_price, p.stock as product_stock,
                   ps.price as sku_price, ps.stock as sku_stock, ps.image as sku_image
            FROM cart c
            JOIN products p ON c.product_id = p.id
            LEFT JOIN product_skus ps ON c.sku_id = ps.id
            WHERE c.id IN (${item_ids.map(() => '?').join(',')}) AND c.user_id = ?
        `, [...item_ids, req.session.userId]);

        if (cartItems.length === 0) {
            return res.status(404).json({ error: '购物车项不存在' });
        }

        const processedItems = cartItems.map(item => ({
            ...item,
            image: item.sku_id ? (item.spec_image || item.sku_image || item.product_image) : item.product_image,
            price: item.sku_id ? (item.sku_price || item.product_price) : item.product_price,
            stock: item.sku_id ? (item.sku_stock !== null ? item.sku_stock : item.product_stock) : item.product_stock
        }));

        const outOfStockItems = processedItems.filter(item => item.stock <= 0);
        if (outOfStockItems.length > 0) {
            return res.status(400).json({ 
                error: '部分商品已无库存', 
                items: outOfStockItems.map(i => i.name + (i.spec_text ? ` (${i.spec_text})` : '')) 
            });
        }

        const insufficientStock = processedItems.filter(item => item.quantity > item.stock);
        if (insufficientStock.length > 0) {
            return res.status(400).json({ 
                error: '部分商品库存不足', 
                items: insufficientStock.map(i => `${i.name}${i.spec_text ? ' (' + i.spec_text + ')' : ''} (当前库存: ${i.stock})`) 
            });
        }

        let totalPrice = 0;
        const orderDetails = [];

        for (const item of processedItems) {
            const itemTotal = item.price * item.quantity;
            totalPrice += itemTotal;
            orderDetails.push({
                product_id: item.product_id,
                sku_id: item.sku_id,
                product_name: item.name,
                product_image: item.image,
                product_price: item.price,
                spec_text: item.spec_text,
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
            for (const item of processedItems) {
                const itemTotal = item.price * item.quantity;
                const result = await runQuery(`
                    INSERT INTO orders (user_id, product_id, sku_id, quantity, total_price, status, spec_text, spec_image)
                    VALUES (?, ?, ?, ?, ?, 'paid', ?, ?)
                `, [req.session.userId, item.product_id, item.sku_id || null, item.quantity, itemTotal, item.spec_text || null, item.spec_image || null]);
                orderIds.push(result.lastID);

                if (item.sku_id) {
                    await runQuery('UPDATE product_skus SET stock = stock - ? WHERE id = ?', [item.quantity, item.sku_id]);
                } else {
                    await runQuery('UPDATE products SET stock = stock - ? WHERE id = ?', [item.quantity, item.product_id]);
                }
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
