<?php
/**
 * این سیستم فقط یک شرکت را پشتیبانی می‌کند و حذف آن مجاز نیست (تمام پروژه‌ها و اطلاعات
 * مالی به آن وابسته‌اند). این صفحه صرفاً یک پیام توضیحی نمایش می‌دهد.
 */
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/../includes/auth.php';

$user = requireRole(['super_admin']);

flash('danger', 'حذف شرکت مجاز نیست. این سیستم بر مبنای یک شرکت با چندین پروژه طراحی شده است.');
redirect('list.php');
