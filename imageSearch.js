const fs = require('fs');
const path = require('path');
const Jimp = require('jimp');
const { runQuery, getQuery, allQuery } = require('./database');

const FEATURE_VECTOR_SIZE = 64;

function cosineSimilarity(vecA, vecB) {
    if (vecA.length !== vecB.length) return 0;
    
    let dotProduct = 0;
    let normA = 0;
    let normB = 0;
    
    for (let i = 0; i < vecA.length; i++) {
        dotProduct += vecA[i] * vecB[i];
        normA += vecA[i] * vecA[i];
        normB += vecB[i] * vecB[i];
    }
    
    const denominator = Math.sqrt(normA) * Math.sqrt(normB);
    if (denominator === 0) return 0;
    
    return dotProduct / denominator;
}

function hammingDistance(hashA, hashB) {
    if (hashA.length !== hashB.length) return Infinity;
    
    let distance = 0;
    for (let i = 0; i < hashA.length; i++) {
        if (hashA[i] !== hashB[i]) {
            distance++;
        }
    }
    return distance;
}

function hammingSimilarity(hashA, hashB) {
    const maxDistance = hashA.length;
    const distance = hammingDistance(hashA, hashB);
    return 1 - (distance / maxDistance);
}

async function computePHash(imagePath) {
    try {
        const image = await Jimp.read(imagePath);
        
        image.resize(32, 32);
        
        image.grayscale();
        
        const dctSize = 32;
        const dct = new Array(dctSize);
        for (let i = 0; i < dctSize; i++) {
            dct[i] = new Array(dctSize);
        }
        
        for (let u = 0; u < 8; u++) {
            for (let v = 0; v < 8; v++) {
                let sum = 0;
                for (let i = 0; i < 32; i++) {
                    for (let j = 0; j < 32; j++) {
                        const pixel = Jimp.intToRGBA(image.getPixelColor(j, i));
                        const gray = pixel.r;
                        const cosU = u === 0 ? 1 / Math.sqrt(2) : 1;
                        const cosV = v === 0 ? 1 / Math.sqrt(2) : 1;
                        sum += gray * 
                            Math.cos((2 * i + 1) * u * Math.PI / 64) * 
                            Math.cos((2 * j + 1) * v * Math.PI / 64) * 
                            cosU * cosV;
                    }
                }
                dct[u][v] = sum / 4;
            }
        }
        
        const topLeft = [];
        for (let u = 0; u < 8; u++) {
            for (let v = 0; v < 8; v++) {
                if (u === 0 && v === 0) continue;
                topLeft.push(dct[u][v]);
            }
        }
        
        let sum = 0;
        for (const val of topLeft) {
            sum += val;
        }
        const avg = sum / topLeft.length;
        
        let hash = '';
        for (const val of topLeft) {
            hash += val > avg ? '1' : '0';
        }
        
        return hash;
    } catch (error) {
        console.error('pHash computation error:', error);
        return null;
    }
}

async function computeColorHistogram(imagePath) {
    try {
        const image = await Jimp.read(imagePath);
        
        image.resize(64, 64);
        
        const bins = 16;
        const histogram = new Array(bins * bins * bins).fill(0);
        
        image.scan(0, 0, image.bitmap.width, image.bitmap.height, function(x, y, idx) {
            const r = this.bitmap.data[idx + 0];
            const g = this.bitmap.data[idx + 1];
            const b = this.bitmap.data[idx + 2];
            
            const rBin = Math.floor((r / 256) * bins);
            const gBin = Math.floor((g / 256) * bins);
            const bBin = Math.floor((b / 256) * bins);
            
            const index = rBin * bins * bins + gBin * bins + bBin;
            histogram[index]++;
        });
        
        const totalPixels = image.bitmap.width * image.bitmap.height;
        const normalized = histogram.map(count => count / totalPixels);
        
        return normalized;
    } catch (error) {
        console.error('Color histogram error:', error);
        return null;
    }
}

function hashToFeatureVector(hash) {
    const vector = [];
    for (let i = 0; i < hash.length; i++) {
        vector.push(hash[i] === '1' ? 1.0 : 0.0);
    }
    
    while (vector.length < FEATURE_VECTOR_SIZE) {
        vector.push(0.0);
    }
    
    return vector.slice(0, FEATURE_VECTOR_SIZE);
}

function combineFeatures(phashVector, colorVector) {
    const combined = [];
    
    for (let i = 0; i < phashVector.length; i++) {
        combined.push(phashVector[i] * 0.7);
    }
    
    const colorSample = [];
    const step = Math.floor(colorVector.length / 8);
    for (let i = 0; i < 8; i++) {
        colorSample.push(colorVector[i * step] * 0.3);
    }
    
    return [...combined.slice(0, 56), ...colorSample];
}

async function extractImageFeatures(imagePath) {
    try {
        const phash = await computePHash(imagePath);
        if (!phash) {
            throw new Error('Failed to compute pHash');
        }
        
        const colorHist = await computeColorHistogram(imagePath);
        
        const phashVector = hashToFeatureVector(phash);
        const features = combineFeatures(phashVector, colorHist || []);
        
        return {
            vector: features,
            phash: phash
        };
    } catch (error) {
        console.error('Feature extraction error:', error);
        
        const fallbackVector = [];
        for (let i = 0; i < FEATURE_VECTOR_SIZE; i++) {
            fallbackVector.push(Math.random());
        }
        return {
            vector: fallbackVector,
            phash: null
        };
    }
}

function generateFeatureVector(seed = null) {
    const vector = [];
    
    if (seed !== null) {
        const hash = simpleHash(String(seed));
        for (let i = 0; i < FEATURE_VECTOR_SIZE; i++) {
            const value = ((hash * (i + 1) * 13) % 200 - 100) / 100;
            vector.push(value);
        }
    } else {
        for (let i = 0; i < FEATURE_VECTOR_SIZE; i++) {
            vector.push((Math.random() * 2 - 1));
        }
    }
    
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    return vector.map(v => v / norm);
}

function simpleHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        const char = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + char;
        hash = hash & hash;
    }
    return Math.abs(hash);
}

async function getProductFeatures(productId) {
    const result = await getQuery(
        'SELECT feature_vector FROM product_features WHERE product_id = ?',
        [productId]
    );
    
    if (result) {
        return JSON.parse(result.feature_vector);
    }
    return null;
}

async function getAllProductFeatures() {
    const results = await allQuery(`
        SELECT pf.product_id, pf.feature_vector, pf.phash, p.name, p.image, p.price, p.stock, p.description
        FROM product_features pf
        JOIN products p ON pf.product_id = p.id
        WHERE p.stock > 0
    `);
    
    return results.map(row => ({
        product_id: row.product_id,
        feature_vector: JSON.parse(row.feature_vector),
        phash: row.phash,
        name: row.name,
        image: row.image,
        price: row.price,
        stock: row.stock,
        description: row.description
    }));
}

async function saveProductFeatures(productId, features, phash = null) {
    const existing = await getQuery(
        'SELECT id FROM product_features WHERE product_id = ?',
        [productId]
    );
    
    if (existing) {
        await runQuery(`
            UPDATE product_features 
            SET feature_vector = ?, phash = ?, updated_at = CURRENT_TIMESTAMP
            WHERE product_id = ?
        `, [JSON.stringify(features), phash, productId]);
    } else {
        await runQuery(`
            INSERT INTO product_features (product_id, feature_vector, phash)
            VALUES (?, ?, ?)
        `, [productId, JSON.stringify(features), phash]);
    }
}

async function generateFeaturesForAllProducts() {
    const products = await allQuery('SELECT id, name, image FROM products');
    
    let generatedCount = 0;
    
    for (const product of products) {
        const existing = await getQuery(
            'SELECT id FROM product_features WHERE product_id = ?',
            [product.id]
        );
        
        if (!existing && product.image) {
            try {
                let imagePath = null;
                
                if (product.image.startsWith('/uploads/')) {
                    imagePath = path.join(__dirname, 'public', product.image);
                } else if (product.image.startsWith('http')) {
                    const features = generateFeatureVector(product.id + '-' + product.name);
                    await saveProductFeatures(product.id, features, null);
                    generatedCount++;
                    continue;
                }
                
                if (imagePath && fs.existsSync(imagePath)) {
                    const result = await extractImageFeatures(imagePath);
                    await saveProductFeatures(product.id, result.vector, result.phash);
                    generatedCount++;
                } else {
                    const features = generateFeatureVector(product.id + '-' + product.name);
                    await saveProductFeatures(product.id, features, null);
                    generatedCount++;
                }
            } catch (error) {
                console.error(`Failed to generate features for product ${product.id}:`, error.message);
                const features = generateFeatureVector(product.id + '-' + product.name);
                await saveProductFeatures(product.id, features, null);
                generatedCount++;
            }
        }
    }
    
    console.log(`已为 ${generatedCount} 个商品生成特征向量`);
}

async function searchSimilarProducts(queryFeatures, queryPHash = null, threshold = 0.7, maxResults = 20) {
    const startTime = Date.now();
    const allFeatures = await getAllProductFeatures();
    
    const results = allFeatures.map(product => {
        let similarity = 0;
        
        if (queryPHash && product.phash) {
            const hashSimilarity = hammingSimilarity(queryPHash, product.phash);
            const vectorSimilarity = cosineSimilarity(queryFeatures, product.feature_vector);
            similarity = hashSimilarity * 0.6 + vectorSimilarity * 0.4;
        } else {
            similarity = cosineSimilarity(queryFeatures, product.feature_vector);
        }
        
        return {
            ...product,
            similarity: similarity,
            feature_vector: undefined,
            phash: undefined
        };
    }).filter(p => p.similarity >= threshold)
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, maxResults);
    
    const searchTime = Date.now() - startTime;
    
    return {
        results,
        search_time_ms: searchTime,
        total_count: results.length
    };
}

async function saveSearchRecord(userId, sessionId, queryImage, resultCount, searchTimeMs, threshold) {
    await runQuery(`
        INSERT INTO search_records 
        (user_id, session_id, query_image, result_count, search_time_ms, threshold_used)
        VALUES (?, ?, ?, ?, ?, ?)
    `, [userId || null, sessionId || null, queryImage || null, resultCount, searchTimeMs, threshold]);
}

async function getSystemConfig(key, defaultValue = null) {
    const result = await getQuery(
        'SELECT config_value FROM system_config WHERE config_key = ?',
        [key]
    );
    return result ? result.config_value : defaultValue;
}

async function setSystemConfig(key, value, description = null) {
    const existing = await getQuery(
        'SELECT id FROM system_config WHERE config_key = ?',
        [key]
    );
    
    if (existing) {
        await runQuery(`
            UPDATE system_config 
            SET config_value = ?, updated_at = CURRENT_TIMESTAMP
            ${description ? ', description = ?' : ''}
            WHERE config_key = ?
        `, description ? [value, description, key] : [value, key]);
    } else {
        await runQuery(`
            INSERT INTO system_config (config_key, config_value, description)
            VALUES (?, ?, ?)
        `, [key, value, description || '']);
    }
}

async function getAllConfigs() {
    return await allQuery('SELECT * FROM system_config ORDER BY config_key');
}

async function getSearchRecords(limit = 100) {
    return await allQuery(`
        SELECT sr.*, u.username
        FROM search_records sr
        LEFT JOIN users u ON sr.user_id = u.id
        ORDER BY sr.created_at DESC
        LIMIT ?
    `, [limit]);
}

module.exports = {
    cosineSimilarity,
    hammingDistance,
    hammingSimilarity,
    generateFeatureVector,
    extractImageFeatures,
    getProductFeatures,
    getAllProductFeatures,
    saveProductFeatures,
    generateFeaturesForAllProducts,
    searchSimilarProducts,
    saveSearchRecord,
    getSystemConfig,
    setSystemConfig,
    getAllConfigs,
    getSearchRecords,
    computePHash,
    computeColorHistogram
};
