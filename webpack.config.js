'use strict';

const fs = require('fs');
const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');

const root = __dirname;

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
          // real <link> in dev too: style-loader painted pages unstyled for a frame on every navigation
          use: [MiniCssExtractPlugin.loader, 'css-loader'],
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

      // Static hosts (GitHub Pages) serve index.html at the site root; send it to the intake page.
      new HtmlWebpackPlugin({
        filename: 'index.html',
        chunks: [],
        inject: false,
        templateContent: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=document-intake.html">
  <title>MaxData</title>
  <script>location.replace('document-intake.html');</script>
</head>
<body><a href="document-intake.html">Open MaxData</a></body>
</html>
`,
      }),

      new MiniCssExtractPlugin({
        filename: isProduction ? 'assets/css/[name].[contenthash:8].css' : 'assets/css/[name].css',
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
