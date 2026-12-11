/**
 * API 配置文件
 * 统一管理后端接口地址
 * 配置来自 tv/.env（或仓库根 .env），需先执行: npm run config:generate
 * 生成文件: src/config/env.js（被 gitignore，运行时由本文件 import）
 */

import { ENV_CONFIG } from './env';

// API 地址（从 .env 读取）
export const API_HOST = ENV_CONFIG.TV_API_HOST;

/**
 * 获取 API 地址
 * @returns {string} API 基础地址
 */
export function getApiHost() {
  return API_HOST.replace(/\/+$/, '');
}

/**
 * API 端点配置
 */
export const API_ENDPOINTS = {
  SHEETS_EXTERNAL: '/api/sheets/external'
};
