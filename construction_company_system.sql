-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Sep 14, 2026 at 07:23 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `construction_company_system`
--

-- --------------------------------------------------------

--
-- Table structure for table `audit_log`
--

CREATE TABLE `audit_log` (
  `id` int(11) NOT NULL,
  `user_id` int(11) DEFAULT NULL,
  `username` varchar(60) DEFAULT NULL,
  `action` varchar(30) NOT NULL,
  `module` varchar(60) NOT NULL,
  `record_id` int(11) DEFAULT NULL,
  `description` varchar(500) DEFAULT NULL,
  `old_data` longtext DEFAULT NULL,
  `new_data` longtext DEFAULT NULL,
  `ip_address` varchar(45) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `audit_log`
--

INSERT INTO `audit_log` (`id`, `user_id`, `username`, `action`, `module`, `record_id`, `description`, `old_data`, `new_data`, `ip_address`, `created_at`) VALUES
(1, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-12 22:35:11'),
(2, 1, 'admin', 'create', 'kahta_accounts', 1, 'ایجاد کهاته جدید: احمد (V1)', NULL, NULL, '::1', '2026-09-12 22:38:19'),
(3, 1, 'admin', 'update', 'companies', 1, 'ویرایش شرکت: امید باوری', NULL, NULL, '::1', '2026-09-12 22:41:37'),
(4, 1, 'admin', 'update', 'projects', 1, 'ویرایش پروژه: لات دوم کندهار', NULL, NULL, '::1', '2026-09-12 22:42:39'),
(5, 1, 'admin', 'create', 'sarafi_companies', 2, 'افزودن شرکت صرافی: شرکت ضرافی خوستیوال', NULL, NULL, '::1', '2026-09-12 22:43:46'),
(6, 1, 'admin', 'delete', 'sarafi_companies', 1, 'حذف شرکت صرافی', NULL, NULL, '::1', '2026-09-12 22:43:51'),
(7, 1, 'admin', 'create', 'users', 2, 'ایجاد کاربر جدید: ahmad@example.com', NULL, NULL, '::1', '2026-09-12 22:45:18'),
(8, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-12 22:45:29'),
(9, 2, 'ahmad@example.com', 'login', 'auth', 2, 'ورود موفق کاربر ahmad@example.com', NULL, NULL, '::1', '2026-09-12 22:45:42'),
(10, 2, 'ahmad@example.com', 'logout', 'auth', 2, 'خروج کاربر ahmad@example.com', NULL, NULL, '::1', '2026-09-12 22:47:08'),
(11, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-12 22:47:25'),
(12, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 08:57:53'),
(13, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 10:40:04'),
(14, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: admin', NULL, NULL, '::1', '2026-09-13 10:40:13'),
(15, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: admin', NULL, NULL, '::1', '2026-09-13 10:40:23'),
(16, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 10:40:33'),
(17, 1, 'admin', 'update', 'companies', 1, 'ویرایش شرکت: امید باوری', NULL, NULL, '::1', '2026-09-13 11:22:22'),
(18, 1, 'admin', 'update', 'companies', 1, 'ویرایش شرکت: امید باوری', NULL, NULL, '::1', '2026-09-13 11:22:24'),
(19, 1, 'admin', 'update', 'companies', 1, 'ویرایش شرکت: امید باوری', NULL, NULL, '::1', '2026-09-13 11:22:43'),
(20, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: admin', NULL, NULL, '::1', '2026-09-13 18:15:27'),
(21, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 18:15:36'),
(22, 1, 'admin', 'delete', 'projects', 2, 'حذف پروژه: پروژه آزمایشی (داده نمونه)', NULL, NULL, '::1', '2026-09-13 18:16:42'),
(23, 1, 'admin', 'update', 'companies', 1, 'ویرایش شرکت: امید باوری', NULL, NULL, '::1', '2026-09-13 18:18:28'),
(24, 1, 'admin', 'update', 'projects', 1, 'ویرایش پروژه: لات دوم کندهار', NULL, NULL, '::1', '2026-09-13 18:50:24'),
(25, 1, 'admin', 'create', 'customers', 7, 'ایجاد مشتری جدید: حاجی ندیم', NULL, NULL, '::1', '2026-09-13 18:51:06'),
(26, 1, 'admin', 'update', 'kahta_accounts', 1, 'ویرایش کهاته: احمد', NULL, NULL, '::1', '2026-09-13 18:52:14'),
(27, 1, 'admin', 'create', 'kahta_accounts', 10, 'ایجاد کهاته جدید: سید اکبر (S1)', NULL, NULL, '::1', '2026-09-13 18:54:27'),
(28, 1, 'admin', 'create', 'kahta_accounts', 11, 'ایجاد کهاته جدید: احمدی (M1)', NULL, NULL, '::1', '2026-09-13 18:54:58'),
(29, 1, 'admin', 'create', 'kahta_accounts', 12, 'ایجاد کهاته جدید: احمدمبین (P1)', NULL, NULL, '::1', '2026-09-13 18:55:27'),
(30, 1, 'admin', 'create', 'kahta_accounts', 13, 'ایجاد کهاته جدید: محمدنبی (C1)', NULL, NULL, '::1', '2026-09-13 18:56:33'),
(31, 1, 'admin', 'create', 'customers', 8, 'ایجاد مشتری جدید: شرکت سیخ گول', NULL, NULL, '::1', '2026-09-13 18:58:15'),
(32, 1, 'admin', 'update', 'money_receipts', 1, 'ویرایش رسید پول', NULL, NULL, '::1', '2026-09-13 19:01:02'),
(33, 1, 'admin', 'create', 'expenses', 16, 'ثبت مصرف جدید', NULL, NULL, '::1', '2026-09-13 19:04:00'),
(34, 1, 'admin', 'create', 'expenses', 17, 'ثبت مصرف جدید', NULL, NULL, '::1', '2026-09-13 19:06:04'),
(35, 1, 'admin', 'delete', 'sarafi_companies', 3, 'حذف شرکت صرافی', NULL, NULL, '::1', '2026-09-13 19:13:09'),
(36, 1, 'admin', 'delete', 'sarafi_companies', 2, 'حذف شرکت صرافی', NULL, NULL, '::1', '2026-09-13 19:13:23'),
(37, 1, 'admin', 'create', 'sarafi_companies', 4, 'افزودن شرکت صرافی: شرکت صرافی خوستیوال', NULL, NULL, '::1', '2026-09-13 20:08:13'),
(38, 1, 'admin', 'update', 'money_receipts', 1, 'ویرایش رسید پول', NULL, NULL, '::1', '2026-09-13 20:17:16'),
(39, 1, 'admin', 'delete', 'expenses', 16, 'حذف مصرف', NULL, NULL, '::1', '2026-09-13 20:17:48'),
(40, 1, 'admin', 'create', 'kahta_accounts', 14, 'ایجاد کهاته جدید: احمد نصیر (V2)', NULL, NULL, '::1', '2026-09-13 20:24:14'),
(41, 1, 'admin', 'create', 'kahta_advances', 9, 'ثبت پیش‌پرداخت جدید', NULL, NULL, '::1', '2026-09-13 20:25:51'),
(42, 1, 'admin', 'update', 'kahta_advances', 9, 'ویرایش پیش‌پرداخت', NULL, NULL, '::1', '2026-09-13 20:26:27'),
(43, 1, 'admin', 'create', 'revenue_to_sarafi', 7, 'ثبت عاید جدید تسلیم‌شده به صرافی', NULL, NULL, '::1', '2026-09-13 20:29:04'),
(44, 1, 'admin', 'update', 'revenue_to_sarafi', 7, 'ویرایش عاید تسلیم‌شده به صرافی', NULL, NULL, '::1', '2026-09-13 20:33:07'),
(45, 1, 'admin', 'update', 'kahta_accounts', 11, 'ویرایش کهاته: احمدی', NULL, NULL, '::1', '2026-09-13 20:40:05'),
(46, 1, 'admin', 'update', 'kahta_accounts', 11, 'ویرایش کهاته: احمدی', NULL, NULL, '::1', '2026-09-13 20:40:18'),
(47, 1, 'admin', 'update', 'kahta_accounts', 11, 'ویرایش کهاته: احمدی', NULL, NULL, '::1', '2026-09-13 20:41:04'),
(48, 1, 'admin', 'update', 'expenses', 17, 'ویرایش مصرف', NULL, NULL, '::1', '2026-09-13 20:41:50'),
(49, 1, 'admin', 'create', 'employees', 11, 'ثبت کارمند جدید: انجینیر محمدسعید', NULL, NULL, '::1', '2026-09-13 20:45:11'),
(50, 1, 'admin', 'update', 'kahta_accounts', 10, 'ویرایش کهاته: انجینر محمدسعید', NULL, NULL, '::1', '2026-09-13 20:46:02'),
(51, 1, 'admin', 'update', 'employees', 11, 'ویرایش کارمند: انجینیر محمدسعید', NULL, NULL, '::1', '2026-09-13 20:46:32'),
(52, 1, 'admin', 'create', 'money_receipts', 12, 'ثبت رسید پول جدید', NULL, NULL, '::1', '2026-09-13 21:38:46'),
(53, 1, 'admin', 'update', 'money_receipts', 12, 'ویرایش رسید پول', NULL, NULL, '::1', '2026-09-13 21:40:17'),
(54, 1, 'admin', 'update', 'kahta_accounts', 11, 'ویرایش کهاته: احمدی', NULL, NULL, '::1', '2026-09-13 21:41:29'),
(55, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 21:44:16'),
(56, 2, 'ahmad@example.com', 'login', 'auth', 2, 'ورود موفق کاربر ahmad@example.com', NULL, NULL, '::1', '2026-09-13 21:44:23'),
(57, 2, 'ahmad@example.com', 'delete', 'kahta_advances', 9, 'حذف پیش‌پرداخت', NULL, NULL, '::1', '2026-09-13 21:48:21'),
(58, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 13, 'حذف کهاته: محمدنبی', NULL, NULL, '::1', '2026-09-13 21:50:49'),
(59, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 11, 'حذف کهاته: احمدی', NULL, NULL, '::1', '2026-09-13 21:50:52'),
(60, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 12, 'حذف کهاته: احمدمبین', NULL, NULL, '::1', '2026-09-13 21:50:54'),
(61, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 10, 'حذف کهاته: انجینر محمدسعید', NULL, NULL, '::1', '2026-09-13 21:50:56'),
(62, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 1, 'حذف کهاته: احمد', NULL, NULL, '::1', '2026-09-13 21:50:58'),
(63, 2, 'ahmad@example.com', 'delete', 'kahta_accounts', 14, 'حذف کهاته: احمد نصیر', NULL, NULL, '::1', '2026-09-13 21:51:00'),
(64, 2, 'ahmad@example.com', 'create', 'kahta_accounts', 15, 'ایجاد کهاته جدید: انجینیر ساحه (S1)', NULL, NULL, '::1', '2026-09-13 21:58:37'),
(65, 2, 'ahmad@example.com', 'create', 'expenses', 18, 'ثبت مصرف جدید', NULL, NULL, '::1', '2026-09-13 21:59:58'),
(66, 2, 'ahmad@example.com', 'create', 'employees', 12, 'ثبت کارمند جدید: انجینیر ساحه', NULL, NULL, '::1', '2026-09-13 22:02:18'),
(67, 2, 'ahmad@example.com', 'create', 'kahta_accounts', 16, 'ایجاد کهاته جدید: لودر (M1)', NULL, NULL, '::1', '2026-09-13 22:04:01'),
(68, 2, 'ahmad@example.com', 'create', 'expenses', 19, 'ثبت مصرف جدید', NULL, NULL, '::1', '2026-09-13 22:04:32'),
(69, 2, 'ahmad@example.com', 'update', 'customers', 8, 'ویرایش مشتری: شرکت سیخ گول', NULL, NULL, '::1', '2026-09-13 22:07:19'),
(70, 2, 'ahmad@example.com', 'create', 'kahta_accounts', 17, 'ایجاد کهاته جدید: سیخ گول گردیزی (V1)', NULL, NULL, '::1', '2026-09-13 22:08:05'),
(71, 2, 'ahmad@example.com', 'update', 'kahta_accounts', 16, 'ویرایش کهاته: لودر', NULL, NULL, '::1', '2026-09-13 22:13:57'),
(72, 2, 'ahmad@example.com', 'create', 'kahta_advances', 10, 'ثبت پیش‌پرداخت جدید', NULL, NULL, '::1', '2026-09-13 22:18:29'),
(73, 2, 'ahmad@example.com', 'create', 'expenses', 20, 'ثبت مصرف جدید', NULL, NULL, '::1', '2026-09-13 22:21:44'),
(74, 2, 'ahmad@example.com', 'create', 'kahta_advances', 11, 'ثبت پیش‌پرداخت جدید', NULL, NULL, '::1', '2026-09-13 22:25:56'),
(75, 2, 'ahmad@example.com', 'create', 'kahta_advances', 12, 'ثبت پیش‌پرداخت جدید', NULL, NULL, '::1', '2026-09-13 22:27:05'),
(76, 2, 'ahmad@example.com', 'create', 'machinery', 9, 'ثبت ماشین جدید: لودر', NULL, NULL, '::1', '2026-09-13 22:43:52'),
(77, 2, 'ahmad@example.com', 'create', 'contracts', 7, 'ثبت قرارداد جدید: قرار داد لودر همرای حاجی ندیم برای پروژه کندهار', NULL, NULL, '::1', '2026-09-13 22:47:15'),
(78, 2, 'ahmad@example.com', 'create', 'employee_attendance', NULL, 'ثبت/به‌روزرسانی حاضری روزانه برای تاریخ 2026-09-13 (2 کارمند)', NULL, NULL, '::1', '2026-09-13 22:48:17'),
(79, 2, 'ahmad@example.com', 'create', 'employee_leaves', 9, 'ثبت مرخصی جدید کارمند', NULL, NULL, '::1', '2026-09-13 22:48:53'),
(80, 2, 'ahmad@example.com', 'logout', 'auth', 2, 'خروج کاربر ahmad@example.com', NULL, NULL, '::1', '2026-09-13 23:01:36'),
(81, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 23:02:11'),
(82, 1, 'admin', 'update', 'users', 2, 'ویرایش کاربر: manager@example.com', NULL, NULL, '::1', '2026-09-13 23:09:28'),
(83, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 23:09:33'),
(84, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: Manager', NULL, NULL, '::1', '2026-09-13 23:09:49'),
(85, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 23:10:04'),
(86, 1, 'admin', 'update', 'users', 2, 'ویرایش کاربر: Manager', NULL, NULL, '::1', '2026-09-13 23:11:14'),
(87, 1, 'admin', 'create', 'users', 3, 'ایجاد کاربر جدید: Monitor', NULL, NULL, '::1', '2026-09-13 23:12:33'),
(88, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 23:12:40'),
(89, 3, 'Monitor', 'login', 'auth', 3, 'ورود موفق کاربر Monitor', NULL, NULL, '::1', '2026-09-13 23:12:54'),
(90, 3, 'Monitor', 'logout', 'auth', 3, 'خروج کاربر Monitor', NULL, NULL, '::1', '2026-09-13 23:13:49'),
(91, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 23:14:04'),
(92, 1, 'admin', 'create', 'users', 4, 'ایجاد کاربر جدید: Finance', NULL, NULL, '::1', '2026-09-13 23:15:42'),
(93, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 23:15:48'),
(94, 4, 'Finance', 'login', 'auth', 4, 'ورود موفق کاربر Finance', NULL, NULL, '::1', '2026-09-13 23:16:12'),
(95, 4, 'Finance', 'logout', 'auth', 4, 'خروج کاربر Finance', NULL, NULL, '::1', '2026-09-13 23:17:05'),
(96, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: Manager', NULL, NULL, '::1', '2026-09-13 23:17:20'),
(97, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: Manager', NULL, NULL, '::1', '2026-09-13 23:17:27'),
(98, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 23:17:47'),
(99, 1, 'admin', 'update', 'users', 2, 'ویرایش کاربر: Manager', NULL, NULL, '::1', '2026-09-13 23:18:06'),
(100, 1, 'admin', 'logout', 'auth', 1, 'خروج کاربر admin', NULL, NULL, '::1', '2026-09-13 23:18:08'),
(101, 2, 'Manager', 'login', 'auth', 2, 'ورود موفق کاربر Manager', NULL, NULL, '::1', '2026-09-13 23:18:21'),
(102, 2, 'Manager', 'logout', 'auth', 2, 'خروج کاربر Manager', NULL, NULL, '::1', '2026-09-13 23:28:11'),
(103, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-13 23:28:28'),
(104, NULL, NULL, 'login_failed', 'auth', NULL, 'تلاش ناموفق ورود برای یوزرنیم: admin', NULL, NULL, '::1', '2026-09-14 09:08:07'),
(105, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-14 09:08:15'),
(106, 1, 'admin', 'login', 'auth', 1, 'ورود موفق کاربر admin', NULL, NULL, '::1', '2026-09-14 09:49:44');

-- --------------------------------------------------------

--
-- Table structure for table `companies`
--

CREATE TABLE `companies` (
  `id` int(11) NOT NULL,
  `name` varchar(150) NOT NULL,
  `address` varchar(255) DEFAULT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `logo_path` varchar(255) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `companies`
--

INSERT INTO `companies` (`id`, `name`, `address`, `phone`, `logo_path`, `is_active`, `created_at`, `updated_at`) VALUES
(1, 'امید باوری', 'شهرنور', '0790010202', NULL, 1, '2026-09-12 22:35:03', '2026-09-12 22:41:37');

-- --------------------------------------------------------

--
-- Table structure for table `contracts`
--

CREATE TABLE `contracts` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `contract_no` varchar(60) DEFAULT NULL,
  `title` varchar(200) NOT NULL,
  `party_type` enum('customer','kahta') NOT NULL DEFAULT 'kahta',
  `customer_id` int(11) DEFAULT NULL,
  `kahta_account_id` int(11) DEFAULT NULL,
  `contract_date` date DEFAULT NULL,
  `start_date` date DEFAULT NULL,
  `end_date` date DEFAULT NULL,
  `amount` decimal(18,2) DEFAULT 0.00,
  `currency_id` int(11) DEFAULT NULL,
  `status` enum('pending','active','completed','terminated') NOT NULL DEFAULT 'active',
  `scope_of_work` text DEFAULT NULL,
  `payment_terms` text DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `attachment_path` varchar(255) DEFAULT NULL,
  `attachment_name` varchar(255) DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `contracts`
--

INSERT INTO `contracts` (`id`, `project_id`, `contract_no`, `title`, `party_type`, `customer_id`, `kahta_account_id`, `contract_date`, `start_date`, `end_date`, `amount`, `currency_id`, `status`, `scope_of_work`, `payment_terms`, `notes`, `attachment_path`, `attachment_name`, `created_by`, `created_at`, `updated_at`) VALUES
(7, 1, '1', 'قرار داد لودر همرای حاجی ندیم برای پروژه کندهار', 'kahta', NULL, 16, '2026-09-01', '2026-09-14', '2026-09-15', 1000.00, 1, 'active', 'طرفین برای فسخ قرار داد باید به طوری کتبی به مدت 20 روز قبل از فسخ قرار داد اطلاع دهد', 'به صورت ماهوار در اخیر ماه پرداخت می گردد', '', NULL, NULL, 2, '2026-09-13 22:47:15', '2026-09-13 22:47:15');

-- --------------------------------------------------------

--
-- Table structure for table `contract_machinery`
--

CREATE TABLE `contract_machinery` (
  `id` int(11) NOT NULL,
  `contract_id` int(11) NOT NULL,
  `machinery_id` int(11) NOT NULL,
  `notes` varchar(255) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `contract_machinery`
--

INSERT INTO `contract_machinery` (`id`, `contract_id`, `machinery_id`, `notes`, `created_at`) VALUES
(9, 7, 9, NULL, '2026-09-13 22:47:15');

-- --------------------------------------------------------

--
-- Table structure for table `currencies`
--

CREATE TABLE `currencies` (
  `id` int(11) NOT NULL,
  `code` varchar(10) NOT NULL,
  `name_fa` varchar(50) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `currencies`
--

INSERT INTO `currencies` (`id`, `code`, `name_fa`) VALUES
(1, 'AFN', 'افغانی'),
(2, 'USD', 'دالر امریکایی');

-- --------------------------------------------------------

--
-- Table structure for table `customers`
--

CREATE TABLE `customers` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `customer_type` enum('individual','company') NOT NULL DEFAULT 'individual',
  `name` varchar(150) NOT NULL,
  `contact_person` varchar(150) DEFAULT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `email` varchar(150) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `id_number` varchar(60) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `attachment_path` varchar(255) DEFAULT NULL,
  `attachment_name` varchar(255) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `customers`
--

INSERT INTO `customers` (`id`, `project_id`, `customer_type`, `name`, `contact_person`, `phone`, `email`, `address`, `id_number`, `notes`, `attachment_path`, `attachment_name`, `is_active`, `created_by`, `created_at`, `updated_at`) VALUES
(7, 1, 'individual', 'حاجی ندیم', '', '0784342843', '', 'شهرنور', '', '', NULL, NULL, 1, 1, '2026-09-13 18:51:06', '2026-09-13 18:51:06'),
(8, 1, 'company', 'شرکت سیخ گول', '', '', '', '', '', '', NULL, NULL, 1, 1, '2026-09-13 18:58:15', '2026-09-13 18:58:15');

-- --------------------------------------------------------

--
-- Table structure for table `employees`
--

CREATE TABLE `employees` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `full_name` varchar(150) NOT NULL,
  `father_name` varchar(150) DEFAULT NULL,
  `tazkira_no` varchar(60) DEFAULT NULL,
  `position` varchar(120) DEFAULT NULL,
  `department` varchar(120) DEFAULT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `address` varchar(255) DEFAULT NULL,
  `hire_date` date DEFAULT NULL,
  `termination_date` date DEFAULT NULL,
  `employment_type` enum('permanent','contract','daily_wage') NOT NULL DEFAULT 'contract',
  `salary_amount` decimal(18,2) DEFAULT 0.00,
  `salary_currency_id` int(11) DEFAULT NULL,
  `status` enum('active','terminated') NOT NULL DEFAULT 'active',
  `kahta_account_id` int(11) DEFAULT NULL,
  `attachment_path` varchar(255) DEFAULT NULL,
  `attachment_name` varchar(255) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `employees`
--

INSERT INTO `employees` (`id`, `project_id`, `full_name`, `father_name`, `tazkira_no`, `position`, `department`, `phone`, `address`, `hire_date`, `termination_date`, `employment_type`, `salary_amount`, `salary_currency_id`, `status`, `kahta_account_id`, `attachment_path`, `attachment_name`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(11, 1, 'انجینیر محمدسعید', 'سعدالله', 'سیب', 'مدیر پروژه لات دوم ولایت کندهار', 'مدیریت', '', '', '2026-01-01', '2026-12-31', 'contract', 12000.00, 1, 'active', NULL, NULL, NULL, '', 1, '2026-09-13 20:45:11', '2026-09-13 20:46:32'),
(12, 1, 'انجینیر ساحه', 'تمنتب', '', '', '', '', '', '2026-09-01', '2026-09-30', 'contract', 10000.00, 1, 'active', 15, NULL, NULL, '', 2, '2026-09-13 22:02:18', '2026-09-13 22:02:18');

-- --------------------------------------------------------

--
-- Table structure for table `employee_attendance`
--

CREATE TABLE `employee_attendance` (
  `id` int(11) NOT NULL,
  `employee_id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `attendance_date` date NOT NULL,
  `status` enum('present','absent','leave','holiday') NOT NULL DEFAULT 'present',
  `notes` varchar(255) DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `employee_attendance`
--

INSERT INTO `employee_attendance` (`id`, `employee_id`, `project_id`, `attendance_date`, `status`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(16, 12, 1, '2026-09-13', 'present', '', 2, '2026-09-13 22:48:17', '2026-09-13 22:48:17'),
(17, 11, 1, '2026-09-13', 'present', '', 2, '2026-09-13 22:48:17', '2026-09-13 22:48:17');

-- --------------------------------------------------------

--
-- Table structure for table `employee_leaves`
--

CREATE TABLE `employee_leaves` (
  `id` int(11) NOT NULL,
  `employee_id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `leave_type` enum('annual','sick','unpaid','other') NOT NULL DEFAULT 'annual',
  `start_date` date NOT NULL,
  `end_date` date NOT NULL,
  `days_count` int(11) DEFAULT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `employee_leaves`
--

INSERT INTO `employee_leaves` (`id`, `employee_id`, `project_id`, `leave_type`, `start_date`, `end_date`, `days_count`, `reason`, `status`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(9, 12, 1, 'annual', '2026-09-13', '2026-09-13', 1, '', 'approved', '', 2, '2026-09-13 22:48:53', '2026-09-13 22:48:53');

-- --------------------------------------------------------

--
-- Table structure for table `expenses`
--

CREATE TABLE `expenses` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `voucher_no` varchar(30) DEFAULT NULL,
  `expense_date` date NOT NULL,
  `expense_date_shamsi` varchar(20) DEFAULT NULL,
  `shamsi_month` varchar(20) DEFAULT NULL,
  `details` text DEFAULT NULL,
  `payer` varchar(150) DEFAULT NULL,
  `kahta_account_id` int(11) DEFAULT NULL,
  `received_via` varchar(150) DEFAULT NULL,
  `bill_no` varchar(60) DEFAULT NULL,
  `paid_from` varchar(150) DEFAULT NULL,
  `category_id` int(11) DEFAULT NULL,
  `amount` decimal(18,2) NOT NULL DEFAULT 0.00,
  `currency_id` int(11) NOT NULL,
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `expenses`
--

INSERT INTO `expenses` (`id`, `project_id`, `voucher_no`, `expense_date`, `expense_date_shamsi`, `shamsi_month`, `details`, `payer`, `kahta_account_id`, `received_via`, `bill_no`, `paid_from`, `category_id`, `amount`, `currency_id`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(17, 1, '2', '2026-09-13', '', '', 'از بابت 10 متر مکعب کرش', 'انجینر سعیدی', NULL, '', '12', 'دفتر ولایتی', 1, 12000.00, 1, '', 1, '2026-09-13 19:06:04', '2026-09-13 19:06:04'),
(18, 1, '2', '2026-09-13', '', '', 'از بابت معاش ماه سیپتمبر سال 2026', 'مدیر پروژه', 15, '', '', 'دفتر ولایتی', 8, 10000.00, 1, '', 2, '2026-09-13 21:59:58', '2026-09-13 21:59:58'),
(19, 1, '', '2026-09-13', '', '', '', '', 16, '', '', 'دفتر ولایتی', 7, 2400.00, 2, '', 2, '2026-09-13 22:04:32', '2026-09-13 22:04:32'),
(20, 1, '', '2026-09-13', '', '', 'بابت تصفیه حساب ماه سپتمبر', 'مدیر پروژه', 16, '', '', '', 7, 600.00, 2, '', 2, '2026-09-13 22:21:44', '2026-09-13 22:21:44');

-- --------------------------------------------------------

--
-- Table structure for table `expense_categories`
--

CREATE TABLE `expense_categories` (
  `id` int(11) NOT NULL,
  `name_fa` varchar(100) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `expense_categories`
--

INSERT INTO `expense_categories` (`id`, `name_fa`) VALUES
(2, 'اجرت کارگر'),
(6, 'تعمیرات و ترمیم'),
(3, 'حمل و نقل'),
(4, 'سوخت و روغنیات'),
(7, 'کرایه ماشین‌آلات'),
(10, 'متفرقه'),
(5, 'مصارف اداری'),
(9, 'مصارف صرافی و بانکی'),
(8, 'معاشات پرسونل'),
(1, 'مواد ساختمانی');

-- --------------------------------------------------------

--
-- Table structure for table `kahta_accounts`
--

CREATE TABLE `kahta_accounts` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `kahta_type_id` int(11) NOT NULL,
  `code` varchar(20) NOT NULL,
  `name` varchar(150) NOT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `kahta_accounts`
--

INSERT INTO `kahta_accounts` (`id`, `project_id`, `kahta_type_id`, `code`, `name`, `phone`, `notes`, `is_active`, `created_at`) VALUES
(15, 1, 1, 'S1', 'انجینیر ساحه', '', '', 1, '2026-09-13 21:58:37'),
(16, 1, 2, 'M1', 'لودر', '', '', 1, '2026-09-13 22:04:01'),
(17, 1, 5, 'V1', 'سیخ گول گردیزی', '', '', 1, '2026-09-13 22:08:05');

-- --------------------------------------------------------

--
-- Table structure for table `kahta_advances`
--

CREATE TABLE `kahta_advances` (
  `id` int(11) NOT NULL,
  `kahta_account_id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `source` enum('internal','site','center') NOT NULL DEFAULT 'site',
  `currency_id` int(11) NOT NULL,
  `amount` decimal(18,2) NOT NULL DEFAULT 0.00,
  `advance_date` date NOT NULL,
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `kahta_advances`
--

INSERT INTO `kahta_advances` (`id`, `kahta_account_id`, `project_id`, `source`, `currency_id`, `amount`, `advance_date`, `notes`, `created_by`, `created_at`) VALUES
(10, 16, 1, 'site', 2, 3000.00, '2026-09-13', 'کرایه یک ماه سپتمبر', 2, '2026-09-13 22:18:28'),
(11, 15, 1, 'site', 1, 10000.00, '2026-09-14', 'طلب معاش', 2, '2026-09-13 22:25:56'),
(12, 15, 1, 'site', 1, 10000.00, '2026-09-14', 'معاش پیش پرداخت', 2, '2026-09-13 22:27:05');

-- --------------------------------------------------------

--
-- Table structure for table `kahta_types`
--

CREATE TABLE `kahta_types` (
  `id` int(11) NOT NULL,
  `code` char(1) NOT NULL,
  `name_fa` varchar(100) NOT NULL,
  `description` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `kahta_types`
--

INSERT INTO `kahta_types` (`id`, `code`, `name_fa`, `description`) VALUES
(1, 'S', 'پرسونل', 'کود پرسونل: S1 - S100'),
(2, 'M', 'ماشینری', 'کود ماشینری: M1 - M100'),
(3, 'P', 'بخش‌های داخلی', 'کود بخش‌های داخلی: P, PB, PO, PC ...'),
(4, 'C', 'قراردادی‌های بزرگ', 'کود قراردادی‌های بزرگ: C1 - C10'),
(5, 'V', 'فروشنده‌ها', 'کود فروشنده‌ها: V1 - V100');

-- --------------------------------------------------------

--
-- Table structure for table `machinery`
--

CREATE TABLE `machinery` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `name` varchar(150) NOT NULL,
  `machine_type` varchar(100) DEFAULT NULL,
  `plate_or_serial_no` varchar(60) DEFAULT NULL,
  `model` varchar(100) DEFAULT NULL,
  `ownership_type` enum('owned','rented') NOT NULL DEFAULT 'owned',
  `owner_name` varchar(150) DEFAULT NULL,
  `daily_rate` decimal(18,2) DEFAULT NULL,
  `currency_id` int(11) DEFAULT NULL,
  `status` enum('active','maintenance','inactive') NOT NULL DEFAULT 'active',
  `notes` text DEFAULT NULL,
  `attachment_path` varchar(255) DEFAULT NULL,
  `attachment_name` varchar(255) DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `machinery`
--

INSERT INTO `machinery` (`id`, `project_id`, `name`, `machine_type`, `plate_or_serial_no`, `model`, `ownership_type`, `owner_name`, `daily_rate`, `currency_id`, `status`, `notes`, `attachment_path`, `attachment_name`, `created_by`, `created_at`, `updated_at`) VALUES
(9, 1, 'لودر', '', '', '', 'rented', 'حاجی ندیم', 1000.00, 1, 'active', '', NULL, NULL, 2, '2026-09-13 22:43:52', '2026-09-13 22:43:52');

-- --------------------------------------------------------

--
-- Table structure for table `money_receipts`
--

CREATE TABLE `money_receipts` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `receipt_no` varchar(30) DEFAULT NULL,
  `whatsapp_date` date DEFAULT NULL,
  `receipt_date` date NOT NULL,
  `receipt_date_shamsi` varchar(20) DEFAULT NULL,
  `details` text DEFAULT NULL,
  `sender` varchar(150) DEFAULT NULL,
  `receiver` varchar(150) DEFAULT NULL,
  `transfer_no` varchar(60) DEFAULT NULL,
  `source_province` varchar(100) DEFAULT NULL,
  `purpose` varchar(150) DEFAULT NULL,
  `amount_project` decimal(18,2) NOT NULL DEFAULT 0.00,
  `currency_id` int(11) NOT NULL,
  `amount_sarafi_total` decimal(18,2) DEFAULT 0.00,
  `currency2_id` int(11) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `money_receipts`
--

INSERT INTO `money_receipts` (`id`, `project_id`, `receipt_no`, `whatsapp_date`, `receipt_date`, `receipt_date_shamsi`, `details`, `sender`, `receiver`, `transfer_no`, `source_province`, `purpose`, `amount_project`, `currency_id`, `amount_sarafi_total`, `currency2_id`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(1, 1, '1', '2026-09-15', '2026-08-02', '', '', 'امیدالله باوری', 'انجینیر سعیدی', '12394', 'کندهار', 'لات دوم کندهار', 100000.00, 1, 10.00, 2, '', 1, '2026-09-12 22:35:03', '2026-09-13 19:01:02'),
(12, 1, '', NULL, '2026-09-13', '', '', '', '', '', '', '', 260000.00, 1, 3580.00, 2, '', 1, '2026-09-13 21:38:46', '2026-09-13 21:38:46');

-- --------------------------------------------------------

--
-- Table structure for table `projects`
--

CREATE TABLE `projects` (
  `id` int(11) NOT NULL,
  `company_id` int(11) NOT NULL,
  `sarafi_company_id` int(11) DEFAULT NULL,
  `name` varchar(150) NOT NULL,
  `code` varchar(30) DEFAULT NULL,
  `location` varchar(150) DEFAULT NULL,
  `start_date` date DEFAULT NULL,
  `end_date` date DEFAULT NULL,
  `status` enum('active','completed','suspended') NOT NULL DEFAULT 'active',
  `description` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `projects`
--

INSERT INTO `projects` (`id`, `company_id`, `sarafi_company_id`, `name`, `code`, `location`, `start_date`, `end_date`, `status`, `description`, `created_at`, `updated_at`) VALUES
(1, 1, NULL, 'لات دوم کندهار', 'PRJ-001', 'کندهار', '2026-09-04', '2028-06-12', 'active', '', '2026-09-12 22:35:03', '2026-09-12 22:42:39');

-- --------------------------------------------------------

--
-- Table structure for table `revenue_to_sarafi`
--

CREATE TABLE `revenue_to_sarafi` (
  `id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `entry_no` varchar(30) DEFAULT NULL,
  `entry_date` date NOT NULL,
  `details` text DEFAULT NULL,
  `amount` decimal(18,2) NOT NULL DEFAULT 0.00,
  `currency_id` int(11) NOT NULL,
  `source_desc` varchar(150) DEFAULT NULL,
  `submitter` varchar(150) DEFAULT NULL,
  `receiver` varchar(150) DEFAULT NULL,
  `location` varchar(150) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_by` int(11) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `revenue_to_sarafi`
--

INSERT INTO `revenue_to_sarafi` (`id`, `project_id`, `entry_no`, `entry_date`, `details`, `amount`, `currency_id`, `source_desc`, `submitter`, `receiver`, `location`, `notes`, `created_by`, `created_at`, `updated_at`) VALUES
(7, 1, '1', '2026-09-13', 'پول متذکره از بابت تکمیلی 20 فیصد تکمیلی کار پروژه لات دوم ولایت کندهار اخذشد', 88000.00, 1, 'انوایس اول-پروژه لات دوم کندهار', 'وزارت اقتصاد', 'انجینیر سعیدی', 'کندهار', '', 1, '2026-09-13 20:29:04', '2026-09-13 20:33:07');

-- --------------------------------------------------------

--
-- Table structure for table `roles`
--

CREATE TABLE `roles` (
  `id` int(11) NOT NULL,
  `role_key` varchar(30) NOT NULL,
  `name_fa` varchar(100) NOT NULL,
  `level` int(11) NOT NULL,
  `description` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `roles`
--

INSERT INTO `roles` (`id`, `role_key`, `name_fa`, `level`, `description`) VALUES
(1, 'super_admin', 'سوپر ادمین', 1, 'دسترسی کامل به تمام شرکت‌ها، پروژه‌ها و تنظیمات سیستم'),
(3, 'project_manager', 'مدیر پروژه', 3, 'مدیریت یک یا چند پروژه مشخص'),
(4, 'accountant', 'محاسب', 4, 'ثبت رسیدات، مصارف، عواید و کهاته‌ها'),
(5, 'viewer', 'ناظر', 5, 'فقط مشاهده گزارش‌ها و اطلاعات (بدون امکان ویرایش)');

-- --------------------------------------------------------

--
-- Table structure for table `sarafi_companies`
--

CREATE TABLE `sarafi_companies` (
  `id` int(11) NOT NULL,
  `company_id` int(11) NOT NULL,
  `name` varchar(150) NOT NULL,
  `contact_person` varchar(150) DEFAULT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `notes` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `sarafi_companies`
--

INSERT INTO `sarafi_companies` (`id`, `company_id`, `name`, `contact_person`, `phone`, `notes`, `created_at`) VALUES
(4, 1, 'شرکت صرافی خوستیوال', '', '', NULL, '2026-09-13 20:08:13');

-- --------------------------------------------------------

--
-- Table structure for table `settings`
--

CREATE TABLE `settings` (
  `setting_key` varchar(60) NOT NULL,
  `setting_value` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `settings`
--

INSERT INTO `settings` (`setting_key`, `setting_value`) VALUES
('default_currency', 'AFN'),
('system_name', 'سیستم مدیریت مالی پروژه‌های ساختمانی');

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(11) NOT NULL,
  `username` varchar(60) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `full_name` varchar(150) NOT NULL,
  `email` varchar(150) DEFAULT NULL,
  `phone` varchar(50) DEFAULT NULL,
  `role_id` int(11) NOT NULL,
  `company_id` int(11) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `last_login` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `username`, `password_hash`, `full_name`, `email`, `phone`, `role_id`, `company_id`, `is_active`, `last_login`, `created_at`, `updated_at`) VALUES
(1, 'admin', '$2y$12$eprhwWsI3LqghUxJLfrvder85fi/rJYmywuwZrkoeJopmw3tm0/HK', 'مدیر سیستم', NULL, NULL, 1, NULL, 1, '2026-09-14 09:49:44', '2026-09-12 22:35:03', '2026-09-14 09:49:44'),
(2, 'Manager', '$2y$10$IS64MKO4kWzk7uM7kA3RA.ICnpaymBQDj6g6Kw/d/MI8lWk4konQq', 'Manager', 'ahmad@example.com', '', 3, 1, 1, '2026-09-13 23:18:21', '2026-09-12 22:45:18', '2026-09-13 23:18:21'),
(3, 'Monitor', '$2y$10$s8s.8zz27ZNsEyZZPvPY/.4zQStYDaN3GGT3lhDaKwQZwx4bB47O6', 'شریک شرکت', 'baqir.soltani92@gmail.com', '', 5, 1, 1, '2026-09-13 23:12:54', '2026-09-13 23:12:33', '2026-09-13 23:12:54'),
(4, 'Finance', '$2y$10$ZDzaP6SypxfKLaWH2nwqEusq2onZu7SM.Ni..1/egdA64q5SCspJq', 'کارمند مالی', '', '', 4, 1, 1, '2026-09-13 23:16:12', '2026-09-13 23:15:42', '2026-09-13 23:16:12');

-- --------------------------------------------------------

--
-- Table structure for table `user_projects`
--

CREATE TABLE `user_projects` (
  `id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `project_id` int(11) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `user_projects`
--

INSERT INTO `user_projects` (`id`, `user_id`, `project_id`, `created_at`) VALUES
(4, 3, 1, '2026-09-13 23:12:33'),
(5, 4, 1, '2026-09-13 23:15:42'),
(6, 2, 1, '2026-09-13 23:18:06');

--
-- Indexes for dumped tables
--

--
-- Indexes for table `audit_log`
--
ALTER TABLE `audit_log`
  ADD PRIMARY KEY (`id`),
  ADD KEY `user_id` (`user_id`);

--
-- Indexes for table `companies`
--
ALTER TABLE `companies`
  ADD PRIMARY KEY (`id`);

--
-- Indexes for table `contracts`
--
ALTER TABLE `contracts`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `customer_id` (`customer_id`),
  ADD KEY `kahta_account_id` (`kahta_account_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `contract_machinery`
--
ALTER TABLE `contract_machinery`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_contract_machine` (`contract_id`,`machinery_id`),
  ADD KEY `machinery_id` (`machinery_id`);

--
-- Indexes for table `currencies`
--
ALTER TABLE `currencies`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `code` (`code`);

--
-- Indexes for table `customers`
--
ALTER TABLE `customers`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `employees`
--
ALTER TABLE `employees`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `salary_currency_id` (`salary_currency_id`),
  ADD KEY `kahta_account_id` (`kahta_account_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `employee_attendance`
--
ALTER TABLE `employee_attendance`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_emp_date` (`employee_id`,`attendance_date`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `employee_leaves`
--
ALTER TABLE `employee_leaves`
  ADD PRIMARY KEY (`id`),
  ADD KEY `employee_id` (`employee_id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `expenses`
--
ALTER TABLE `expenses`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `kahta_account_id` (`kahta_account_id`),
  ADD KEY `category_id` (`category_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `expense_categories`
--
ALTER TABLE `expense_categories`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `name_fa` (`name_fa`);

--
-- Indexes for table `kahta_accounts`
--
ALTER TABLE `kahta_accounts`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_project_code` (`project_id`,`code`),
  ADD KEY `kahta_type_id` (`kahta_type_id`);

--
-- Indexes for table `kahta_advances`
--
ALTER TABLE `kahta_advances`
  ADD PRIMARY KEY (`id`),
  ADD KEY `kahta_account_id` (`kahta_account_id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `kahta_types`
--
ALTER TABLE `kahta_types`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `code` (`code`);

--
-- Indexes for table `machinery`
--
ALTER TABLE `machinery`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `money_receipts`
--
ALTER TABLE `money_receipts`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `currency2_id` (`currency2_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `projects`
--
ALTER TABLE `projects`
  ADD PRIMARY KEY (`id`),
  ADD KEY `company_id` (`company_id`),
  ADD KEY `sarafi_company_id` (`sarafi_company_id`);

--
-- Indexes for table `revenue_to_sarafi`
--
ALTER TABLE `revenue_to_sarafi`
  ADD PRIMARY KEY (`id`),
  ADD KEY `project_id` (`project_id`),
  ADD KEY `currency_id` (`currency_id`),
  ADD KEY `created_by` (`created_by`);

--
-- Indexes for table `roles`
--
ALTER TABLE `roles`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `role_key` (`role_key`);

--
-- Indexes for table `sarafi_companies`
--
ALTER TABLE `sarafi_companies`
  ADD PRIMARY KEY (`id`),
  ADD KEY `company_id` (`company_id`);

--
-- Indexes for table `settings`
--
ALTER TABLE `settings`
  ADD PRIMARY KEY (`setting_key`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `username` (`username`),
  ADD KEY `role_id` (`role_id`),
  ADD KEY `company_id` (`company_id`);

--
-- Indexes for table `user_projects`
--
ALTER TABLE `user_projects`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uniq_user_project` (`user_id`,`project_id`),
  ADD KEY `project_id` (`project_id`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `audit_log`
--
ALTER TABLE `audit_log`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=107;

--
-- AUTO_INCREMENT for table `companies`
--
ALTER TABLE `companies`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `contracts`
--
ALTER TABLE `contracts`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT for table `contract_machinery`
--
ALTER TABLE `contract_machinery`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=10;

--
-- AUTO_INCREMENT for table `currencies`
--
ALTER TABLE `currencies`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `customers`
--
ALTER TABLE `customers`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=9;

--
-- AUTO_INCREMENT for table `employees`
--
ALTER TABLE `employees`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `employee_attendance`
--
ALTER TABLE `employee_attendance`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=18;

--
-- AUTO_INCREMENT for table `employee_leaves`
--
ALTER TABLE `employee_leaves`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=10;

--
-- AUTO_INCREMENT for table `expenses`
--
ALTER TABLE `expenses`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=21;

--
-- AUTO_INCREMENT for table `expense_categories`
--
ALTER TABLE `expense_categories`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=11;

--
-- AUTO_INCREMENT for table `kahta_accounts`
--
ALTER TABLE `kahta_accounts`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=18;

--
-- AUTO_INCREMENT for table `kahta_advances`
--
ALTER TABLE `kahta_advances`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `kahta_types`
--
ALTER TABLE `kahta_types`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `machinery`
--
ALTER TABLE `machinery`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=10;

--
-- AUTO_INCREMENT for table `money_receipts`
--
ALTER TABLE `money_receipts`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `projects`
--
ALTER TABLE `projects`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `revenue_to_sarafi`
--
ALTER TABLE `revenue_to_sarafi`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT for table `roles`
--
ALTER TABLE `roles`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- AUTO_INCREMENT for table `sarafi_companies`
--
ALTER TABLE `sarafi_companies`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=5;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=5;

--
-- AUTO_INCREMENT for table `user_projects`
--
ALTER TABLE `user_projects`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=7;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `audit_log`
--
ALTER TABLE `audit_log`
  ADD CONSTRAINT `audit_log_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `contracts`
--
ALTER TABLE `contracts`
  ADD CONSTRAINT `contracts_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `contracts_ibfk_2` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `contracts_ibfk_3` FOREIGN KEY (`kahta_account_id`) REFERENCES `kahta_accounts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `contracts_ibfk_4` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `contracts_ibfk_5` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `contract_machinery`
--
ALTER TABLE `contract_machinery`
  ADD CONSTRAINT `contract_machinery_ibfk_1` FOREIGN KEY (`contract_id`) REFERENCES `contracts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `contract_machinery_ibfk_2` FOREIGN KEY (`machinery_id`) REFERENCES `machinery` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `customers`
--
ALTER TABLE `customers`
  ADD CONSTRAINT `customers_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `customers_ibfk_2` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `employees`
--
ALTER TABLE `employees`
  ADD CONSTRAINT `employees_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `employees_ibfk_2` FOREIGN KEY (`salary_currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `employees_ibfk_3` FOREIGN KEY (`kahta_account_id`) REFERENCES `kahta_accounts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `employees_ibfk_4` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `employee_attendance`
--
ALTER TABLE `employee_attendance`
  ADD CONSTRAINT `employee_attendance_ibfk_1` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `employee_attendance_ibfk_2` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `employee_attendance_ibfk_3` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `employee_leaves`
--
ALTER TABLE `employee_leaves`
  ADD CONSTRAINT `employee_leaves_ibfk_1` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `employee_leaves_ibfk_2` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `employee_leaves_ibfk_3` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `expenses`
--
ALTER TABLE `expenses`
  ADD CONSTRAINT `expenses_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `expenses_ibfk_2` FOREIGN KEY (`kahta_account_id`) REFERENCES `kahta_accounts` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `expenses_ibfk_3` FOREIGN KEY (`category_id`) REFERENCES `expense_categories` (`id`) ON DELETE SET NULL,
  ADD CONSTRAINT `expenses_ibfk_4` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `expenses_ibfk_5` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `kahta_accounts`
--
ALTER TABLE `kahta_accounts`
  ADD CONSTRAINT `kahta_accounts_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `kahta_accounts_ibfk_2` FOREIGN KEY (`kahta_type_id`) REFERENCES `kahta_types` (`id`);

--
-- Constraints for table `kahta_advances`
--
ALTER TABLE `kahta_advances`
  ADD CONSTRAINT `kahta_advances_ibfk_1` FOREIGN KEY (`kahta_account_id`) REFERENCES `kahta_accounts` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `kahta_advances_ibfk_2` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `kahta_advances_ibfk_3` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `kahta_advances_ibfk_4` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `machinery`
--
ALTER TABLE `machinery`
  ADD CONSTRAINT `machinery_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `machinery_ibfk_2` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `machinery_ibfk_3` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `money_receipts`
--
ALTER TABLE `money_receipts`
  ADD CONSTRAINT `money_receipts_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `money_receipts_ibfk_2` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `money_receipts_ibfk_3` FOREIGN KEY (`currency2_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `money_receipts_ibfk_4` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `projects`
--
ALTER TABLE `projects`
  ADD CONSTRAINT `projects_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `projects_ibfk_2` FOREIGN KEY (`sarafi_company_id`) REFERENCES `sarafi_companies` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `revenue_to_sarafi`
--
ALTER TABLE `revenue_to_sarafi`
  ADD CONSTRAINT `revenue_to_sarafi_ibfk_1` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `revenue_to_sarafi_ibfk_2` FOREIGN KEY (`currency_id`) REFERENCES `currencies` (`id`),
  ADD CONSTRAINT `revenue_to_sarafi_ibfk_3` FOREIGN KEY (`created_by`) REFERENCES `users` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `sarafi_companies`
--
ALTER TABLE `sarafi_companies`
  ADD CONSTRAINT `sarafi_companies_ibfk_1` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE;

--
-- Constraints for table `users`
--
ALTER TABLE `users`
  ADD CONSTRAINT `users_ibfk_1` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`),
  ADD CONSTRAINT `users_ibfk_2` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `user_projects`
--
ALTER TABLE `user_projects`
  ADD CONSTRAINT `user_projects_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `user_projects_ibfk_2` FOREIGN KEY (`project_id`) REFERENCES `projects` (`id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
