<?php
declare(strict_types=1);

/**
 * AvengersAssemble — REST API Front Controller
 * All /api/* traffic routes here via .htaccess
 */

require_once __DIR__ . '/lib/db.php';
require_once __DIR__ . '/lib/auth.php';
require_once __DIR__ . '/lib/calendar.php';
require_once __DIR__ . '/lib/ledger.php';
require_once __DIR__ . '/lib/mailer.php';
require_once __DIR__ . '/lib/webpush.php';
require_once __DIR__ . '/lib/notifications.php';

require_once __DIR__ . '/controllers/AuthController.php';
require_once __DIR__ . '/controllers/LeaveController.php';
require_once __DIR__ . '/controllers/ExtraWorkController.php';
require_once __DIR__ . '/controllers/SettlementController.php';
require_once __DIR__ . '/controllers/LedgerController.php';
require_once __DIR__ . '/controllers/NotificationController.php';
require_once __DIR__ . '/controllers/AnnouncementController.php';
require_once __DIR__ . '/controllers/AdminController.php';
require_once __DIR__ . '/controllers/TravelController.php';
require_once __DIR__ . '/controllers/OutstationController.php';
require_once __DIR__ . '/controllers/AppAccessController.php';

set_exception_handler(function (Throwable $e): void {
    error_log('[Stark API Exception] ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    $msg = ($e instanceof PDOException) ? 'Database operation failed. Please check server configuration.' : $e->getMessage();
    App::error($msg, 500);
});

App::config();

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$route  = trim((string)($_GET['route'] ?? ''), '/');

if ($route === '' && !empty($_SERVER['PATH_INFO'])) {
    $route = trim((string)$_SERVER['PATH_INFO'], '/');
}

// CSRF Protection on all state-changing requests (POST / PUT / DELETE)
if (in_array($method, ['POST', 'PUT', 'DELETE'], true)) {
    $xrw = (string)($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '');
    if ($xrw !== 'StarkPWA') {
        App::error('Forbidden: Missing CSRF request header.', 403);
    }
    $origin = (string)($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '' && strtolower($origin) !== 'null') {
        $stripWww   = static fn(string $h): string => preg_replace('/^www\./i', '', strtolower(trim($h)));
        $origHost   = $stripWww((string)(parse_url($origin, PHP_URL_HOST) ?? ''));
        $appUrl     = rtrim((string)(App::config()['app_url'] ?? ''), '/');
        $appHost    = $appUrl !== '' ? $stripWww((string)(parse_url($appUrl, PHP_URL_HOST) ?? '')) : '';
        $serverHost = $stripWww((string)(explode(':', (string)($_SERVER['HTTP_HOST'] ?? ''))[0]));
        $isLocal    = in_array($origHost, ['localhost', '127.0.0.1'], true);
        $allowed    = array_filter([$appHost, $serverHost]);
        if (!$isLocal && !empty($allowed) && !in_array($origHost, $allowed, true)) {
            App::error('Forbidden: Cross-origin request rejected.', 403);
        }
    }
}

// Health check
if ($route === 'health' && $method === 'GET') {
    $vCfg = App::config()['vapid'] ?? [];
    $vapidReady = !empty($vCfg['enabled']) && !empty($vCfg['public_key']) && !empty($vCfg['private_key']);
    App::json([
        'ok'          => true,
        'app'         => 'AvengersAssemble API',
        'version'     => '1.0.0-beta.8',
        'vapid_ready' => $vapidReady,
        'timezone'    => date_default_timezone_get(),
        'time'        => date('c'),
    ]);
}

// Auth routes
if ($route === 'auth/login' && $method === 'POST')       AuthController::login();
if ($route === 'auth/register' && $method === 'POST')    AuthController::register();
if ($route === 'auth/logout' && $method === 'POST')      AuthController::logout();
if ($route === 'auth/me' && $method === 'GET')           AuthController::me();
if ($route === 'auth/change-pin' && $method === 'POST')  AuthController::changePin();
if ($route === 'auth/preferences' && $method === 'POST') AuthController::updatePreferences();
if ($route === 'auth/profile' && $method === 'POST')     AuthController::updateProfile();

// Leaves routes
if ($route === 'leaves/preview' && $method === 'POST')   LeaveController::preview();
if ($route === 'leaves/mine' && $method === 'GET')       LeaveController::listMine();
if ($route === 'leaves/queue' && $method === 'GET')      LeaveController::listQueue();
if ($route === 'leaves' && $method === 'POST')           LeaveController::apply();
if (preg_match('#^leaves/(\d+)/cancel$#', $route, $m) && $method === 'POST') LeaveController::cancel((int)$m[1]);
if (preg_match('#^leaves/(\d+)/decide$#', $route, $m) && $method === 'POST') LeaveController::decide((int)$m[1]);

// Extra Working Days routes
if ($route === 'extra-work/validate' && $method === 'GET')  ExtraWorkController::validateDate();
if ($route === 'extra-work/mine' && $method === 'GET')      ExtraWorkController::listMine();
if ($route === 'extra-work/queue' && $method === 'GET')     ExtraWorkController::listQueue();
if ($route === 'extra-work' && $method === 'POST')          ExtraWorkController::submit();
if (preg_match('#^extra-work/(\d+)/withdraw$#', $route, $m) && $method === 'POST') ExtraWorkController::withdraw((int)$m[1]);
if (preg_match('#^extra-work/(\d+)/decide$#', $route, $m) && $method === 'POST')   ExtraWorkController::decide((int)$m[1]);

// Settlements routes
if ($route === 'settlements/mine' && $method === 'GET')  SettlementController::listMine();
if ($route === 'settlements' && $method === 'GET')       SettlementController::listAll();
if ($route === 'settlements' && $method === 'POST')      SettlementController::create();

// Passbook, Calendar & Holidays
if ($route === 'ledger/passbook' && $method === 'GET')   LedgerController::passbook();
if ($route === 'calendar/team' && $method === 'GET')     LedgerController::teamCalendar();
if ($route === 'holidays' && $method === 'GET')          LedgerController::holidays();

// Notifications & Web Push
if ($route === 'notifications' && $method === 'GET')              NotificationController::listMine();
if ($route === 'notifications/read-all' && $method === 'POST')    NotificationController::markAllRead();
if (preg_match('#^notifications/(\d+)/read$#', $route, $m) && $method === 'POST') NotificationController::markRead((int)$m[1]);
if ($route === 'push/subscribe' && $method === 'POST')            NotificationController::subscribePush();
if ($route === 'push/unsubscribe' && $method === 'POST')          NotificationController::unsubscribePush();
if ($route === 'push/status' && $method === 'GET')                NotificationController::pushStatus();
if ($route === 'push/test' && $method === 'POST')                 NotificationController::testPush();

// Official Notices / Announcements
if ($route === 'announcements' && $method === 'GET')                              AnnouncementController::listVisible();
if ($route === 'announcements' && $method === 'POST')                             AnnouncementController::create();
if (preg_match('#^announcements/(\d+)$#', $route, $m) && $method === 'PUT')       AnnouncementController::update((int)$m[1]);
if (preg_match('#^announcements/(\d+)$#', $route, $m) && $method === 'DELETE')    AnnouncementController::delete((int)$m[1]);

// Travel / Fuel Expense Log
if ($route === 'travel/mine' && $method === 'GET')                                TravelController::listMine();
if ($route === 'travel/register' && $method === 'GET')                            TravelController::listRegister();
if ($route === 'travel' && $method === 'POST')                                    TravelController::create();
if (preg_match('#^travel/(\d+)$#', $route, $m) && $method === 'PUT')              TravelController::update((int)$m[1]);
if (preg_match('#^travel/(\d+)$#', $route, $m) && $method === 'DELETE')           TravelController::delete((int)$m[1]);
if (preg_match('#^travel/routes/(\d+)$#', $route, $m) && $method === 'DELETE')    TravelController::deleteRoute((int)$m[1]);

// Outstation Work Travel Fixed Daily Allowance
if ($route === 'outstation/mine' && $method === 'GET')                            OutstationController::listMine();
if ($route === 'outstation/register' && $method === 'GET')                        OutstationController::listRegister();
if ($route === 'outstation' && $method === 'POST')                                OutstationController::create();
if (preg_match('#^outstation/(\d+)$#', $route, $m) && $method === 'PUT')          OutstationController::update((int)$m[1]);
if (preg_match('#^outstation/(\d+)$#', $route, $m) && $method === 'DELETE')       OutstationController::delete((int)$m[1]);

// Connected Stark Apps & Individual Access Control
if ($route === 'apps/my' && $method === 'GET')                                    AppAccessController::listMine();
if ($route === 'apps' && $method === 'GET')                                       AppAccessController::listAll();
if ($route === 'apps' && $method === 'POST')                                      AppAccessController::createApp();
if (preg_match('#^apps/(\d+)$#', $route, $m) && $method === 'PUT')                AppAccessController::updateApp((int)$m[1]);
if (preg_match('#^apps/(\d+)$#', $route, $m) && $method === 'DELETE')             AppAccessController::deleteApp((int)$m[1]);
if (preg_match('#^apps/(\d+)/access$#', $route, $m) && $method === 'POST')        AppAccessController::setAccess((int)$m[1]);

// Admin & Director user/registration routes
if ($route === 'admin/users' && $method === 'GET')                AdminController::listUsers();
if ($route === 'admin/users' && $method === 'POST')               AdminController::createUser();
if ($route === 'admin/users/bulk-import' && $method === 'POST')   AdminController::bulkImportUsers();
if ($route === 'admin/users/assign-emp-codes' && $method === 'POST') AdminController::assignEmpCodesByDoj();
if ($route === 'admin/users/bulk-batch' && $method === 'POST')     AdminController::bulkAssignBatch();
if ($route === 'admin/registrations' && $method === 'GET')        AdminController::listRegistrations();
if (preg_match('#^admin/registrations/(\d+)/decide$#', $route, $m) && $method === 'POST') AdminController::decideRegistration((int)$m[1]);
if (preg_match('#^admin/users/(\d+)/impact$#', $route, $m) && $method === 'GET')          AdminController::userImpact((int)$m[1]);
if (preg_match('#^admin/users/(\d+)/history$#', $route, $m) && $method === 'GET')         AdminController::userHistory((int)$m[1]);
if (preg_match('#^admin/users/(\d+)$#', $route, $m) && $method === 'PUT')           AdminController::updateUser((int)$m[1]);
if (preg_match('#^admin/users/(\d+)/reset-pin$#', $route, $m) && $method === 'POST') AdminController::resetPin((int)$m[1]);
if ($route === 'admin/adjust-balance' && $method === 'POST')      AdminController::adjustBalance();
if ($route === 'admin/settings/history' && $method === 'GET')     AdminController::settingsHistory();
if ($route === 'admin/settings' && $method === 'POST')            AdminController::updateSettings();
if ($route === 'admin/saturday-pause' && $method === 'POST')      AdminController::setSaturdayPause();
if ($route === 'admin/org-catalog' && $method === 'GET')          AdminController::listOrgCatalog();
if ($route === 'admin/org-catalog/departments' && $method === 'POST')  AdminController::saveOrgItem('department');
if ($route === 'admin/org-catalog/designations' && $method === 'POST') AdminController::saveOrgItem('designation');
if (preg_match('#^admin/org-catalog/departments/(\d+)/impact$#', $route, $m) && $method === 'GET')   AdminController::orgItemImpact('department', (int)$m[1]);
if (preg_match('#^admin/org-catalog/designations/(\d+)/impact$#', $route, $m) && $method === 'GET')  AdminController::orgItemImpact('designation', (int)$m[1]);
if (preg_match('#^admin/org-catalog/departments/(\d+)$#', $route, $m) && $method === 'PUT')           AdminController::renameOrgItem('department', (int)$m[1]);
if (preg_match('#^admin/org-catalog/designations/(\d+)$#', $route, $m) && $method === 'PUT')          AdminController::renameOrgItem('designation', (int)$m[1]);
if (preg_match('#^admin/org-catalog/departments/(\d+)$#', $route, $m) && $method === 'DELETE')  AdminController::deleteOrgItem('department', (int)$m[1]);
if (preg_match('#^admin/org-catalog/designations/(\d+)$#', $route, $m) && $method === 'DELETE') AdminController::deleteOrgItem('designation', (int)$m[1]);
if ($route === 'admin/email-outbox' && $method === 'GET')         AdminController::emailOutbox();
if (preg_match('#^admin/email-outbox/(\d+)/send$#', $route, $m) && $method === 'POST') AdminController::resendOutboxEmail((int)$m[1]);
if ($route === 'admin/mail-settings' && $method === 'POST')       AdminController::updateMailSettings();
if ($route === 'admin/mail-test' && $method === 'POST')           AdminController::sendTestEmail();
if ($route === 'admin/holidays' && $method === 'POST')            AdminController::saveHoliday();
if (preg_match('#^admin/holidays/(\d+)/impact$#', $route, $m) && $method === 'GET')   AdminController::holidayImpact((int)$m[1]);
if (preg_match('#^admin/holidays/(\d+)$#', $route, $m) && $method === 'PUT')          AdminController::updateHoliday((int)$m[1]);
if (preg_match('#^admin/holidays/(\d+)$#', $route, $m) && $method === 'DELETE')      AdminController::deleteHoliday((int)$m[1]);
if ($route === 'admin/carry-forward/preview' && $method === 'GET') AdminController::previewCarryForward();
if ($route === 'admin/carry-forward/run' && $method === 'POST')    AdminController::runCarryForward();
if ($route === 'admin/audit-logs' && $method === 'GET')           AdminController::auditLogs();
if ($route === 'admin/export/payroll' && $method === 'GET')       AdminController::exportPayrollCsv();
if ($route === 'admin/export/employees' && $method === 'GET')     AdminController::exportEmployeesCsv();

App::error("Endpoint not found: {$method} /api/{$route}", 404);
