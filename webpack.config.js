'use strict';

const fs = require('fs');
const path = require('path');
const webpack = require('webpack');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

const root = __dirname;

/**
 * Minimal .env reader so the build does not need an extra dependency.
 * Existing process.env values always win.
 */
function loadEnv(fileName) {
  const file = path.resolve(root, fileName);
  if (!fs.existsSync(file)) return {};

  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .reduce((env, line) => {
      const match = /^\s*([\w.-]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!match || line.trim().startsWith('#')) return env;
      env[match[1]] = match[2].replace(/^["']|["']$/g, '');
      return env;
    }, {});
}

const fileEnv = loadEnv('.env');
const env = (key, fallback) => process.env[key] || fileEnv[key] || fallback;

/** SVG sprite (all <symbol> icons) is injected into every page template. */
const icons = fs.readFileSync(path.resolve(root, 'src/partials/icons.html'), 'utf8');

const pages = [
  {
    entry: 'login',
    template: 'src/pages/login.html',
    title: 'MaxData — Sign in',
  },
  {
    entry: 'document-intake',
    template: 'src/pages/document-intake.html',
    title: 'MaxData — Document Intake & Scanning',
  },
  {
    entry: 'extraction-review',
    template: 'src/pages/extraction-review.html',
    title: 'MaxData — Extraction Review & Import',
  },
];

module.exports = (environment = {}, argv = {}) => {
  const isProduction = argv.mode === 'production';

  return {
    entry: pages.reduce((entries, page) => {
      entries[page.entry] = path.resolve(root, `src/js/pages/${page.entry}.js`);
      return entries;
    }, {}),

    output: {
      path: path.resolve(root, 'dist'),
      filename: isProduction ? 'assets/js/[name].[contenthash:8].js' : 'assets/js/[name].js',
      assetModuleFilename: 'assets/media/[name].[contenthash:8][ext]',
      clean: true,
      publicPath: '',
    },

    resolve: {
      extensions: ['.js'],
      alias: {
        '@': path.resolve(root, 'src'),
      },
    },

    module: {
      rules: [
        {
          test: /\.css$/i,
          use: [isProduction ? MiniCssExtractPlugin.loader : 'style-loader', 'css-loader'],
        },
        {
          test: /\.(png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot)$/i,
          type: 'asset/resource',
        },
      ],
    },

    plugins: [
      ...pages.map(
        (page) =>
          new HtmlWebpackPlugin({
            filename: `${page.entry}.html`,
            template: path.resolve(root, page.template),
            title: page.title,
            chunks: [page.entry],
            inject: 'body',
            scriptLoading: 'defer',
            templateParameters: { icons },
            minify: isProduction && {
              collapseWhitespace: true,
              removeComments: true,
              minifyCSS: false,
              minifyJS: false,
            },
          })
      ),

      ...(isProduction ? [new MiniCssExtractPlugin({ filename: 'assets/css/[name].[contenthash:8].css' })] : []),

      new webpack.DefinePlugin({
        'process.env.API_BASE_URL': JSON.stringify(env('API_BASE_URL', '/api')),
        'process.env.USE_MOCKS': JSON.stringify(env('USE_MOCKS', 'false')),
        'process.env.API_TIMEOUT_MS': JSON.stringify(env('API_TIMEOUT_MS', '15000')),
        'process.env.API_TOKEN_STORAGE_KEY': JSON.stringify(env('API_TOKEN_STORAGE_KEY', 'maxdata.api.token')),
      }),
    ],

    devtool: isProduction ? false : 'eval-cheap-module-source-map',

    optimization: {
      splitChunks: {
        cacheGroups: {
          vendor: {
            test: /[\\/]node_modules[\\/]/,
            name: 'vendor',
            chunks: 'all',
          },
        },
      },
    },

    performance: { hints: false },

    devServer: {
      port: 3000,
      // /api -> FastAPI, prefix stripped; browser sees one origin, so no CORS in dev
      proxy: [
        {
          context: ['/api'],
          // not localhost: Windows resolves it to ::1 first, the backend listens on IPv4 only
          target: 'http://127.0.0.1:8000',
          pathRewrite: { '^/api': '' },
        },
      ],
      // gzip holds small writes back, so /process_folder's progress events would arrive in bursts
      compress: false,
      open: true,
      hot: true,
      static: {
        directory: path.resolve(root, 'dist'),
        publicPath: '/',
      },
      client: {
        overlay: { errors: true, warnings: false },
      },
      historyApiFallback: {
        rewrites: [
          { from: /^\/$/, to: '/document-intake.html' },
          { from: /^\/login\/?$/, to: '/login.html' },
          { from: /^\/intake\/?$/, to: '/document-intake.html' },
          { from: /^\/review\/?$/, to: '/extraction-review.html' },
        ],
      },
    },
  };
};
