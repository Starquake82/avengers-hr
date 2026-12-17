<?php
declare(strict_types=1);

/**
 * Zero-Dependency PHP 8 Web Push (VAPID ES256 + RFC 8291 aes128gcm)
 * Runs natively on Shared Hosting using standard PHP OpenSSL + cURL extensions.
 */

final class WebPush
{
    public static function base64UrlEncode(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    public static function base64UrlDecode(string $str): string
    {
        $pad = strlen($str) % 4;
        if ($pad > 0) {
            $str .= str_repeat('=', 4 - $pad);
        }
        return base64_decode(strtr($str, '-_', '+/')) ?: '';
    }

    /**
     * Generates a fresh VAPID P-256 keypair (used once by api/setup.php).
     */
    public static function generateVapidKeys(): array
    {
        $key = openssl_pkey_new([
            'curve_name'       => 'prime256v1',
            'private_key_type' => OPENSSL_KEYTYPE_EC,
        ]);
        if (!$key) {
            throw new RuntimeException('OpenSSL failed to generate P-256 VAPID keypair.');
        }
        $details = openssl_pkey_get_details($key);
        $ec = $details['ec'];
        $x = str_pad($ec['x'], 32, "\0", STR_PAD_LEFT);
        $y = str_pad($ec['y'], 32, "\0", STR_PAD_LEFT);
        $d = str_pad($ec['d'], 32, "\0", STR_PAD_LEFT);

        return [
            'public_key'  => self::base64UrlEncode("\x04" . $x . $y),
            'private_key' => self::base64UrlEncode($d),
        ];
    }

    public static function sendToUser(int $userId, string $title, string $body, string $url = '#/dashboard'): int
    {
        $report = self::sendDetailedToUser($userId, $title, $body, $url);
        return (int)$report['sent'];
    }

    public static function sendDetailedToUser(int $userId, string $title, string $body, string $url = '#/dashboard'): array
    {
        $cfg = App::config()['vapid'] ?? [];
        $vapidEnabled = !empty($cfg['enabled']) && !empty($cfg['public_key']) && !empty($cfg['private_key']);
        $hasCurl = function_exists('curl_init');
        $hasOpenssl = function_exists('openssl_pkey_new') && function_exists('openssl_pkey_derive');

        $report = [
            'vapid_enabled'   => $vapidEnabled,
            'has_curl'        => $hasCurl,
            'has_openssl'     => $hasOpenssl,
            'subscriptions'   => 0,
            'sent'            => 0,
            'failed'          => 0,
            'expired_removed' => 0,
            'results'         => [],
        ];

        if (!$vapidEnabled || !$hasCurl || !$hasOpenssl) {
            error_log('[Stark WebPush] Skipped: vapid_enabled=' . ($vapidEnabled ? '1' : '0') . ' curl=' . ($hasCurl ? '1' : '0') . ' openssl=' . ($hasOpenssl ? '1' : '0'));
            return $report;
        }

        $stmt = App::db()->prepare('SELECT id, endpoint, p256dh, auth, user_agent FROM push_subscriptions WHERE user_id = ?');
        $stmt->execute([$userId]);
        $subs = $stmt->fetchAll();
        $report['subscriptions'] = count($subs);
        if (!$subs) {
            return $report;
        }

        $payload = json_encode([
            'title' => $title,
            'body'  => $body,
            'url'   => $url,
            'icon'  => 'assets/icons/icon-192.png',
            'badge' => 'assets/icons/icon-192.png',
            'tag'   => 'ornate-' . time() . '-' . random_int(100, 999),
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

        foreach ($subs as $sub) {
            $host = (string)(parse_url($sub['endpoint'], PHP_URL_HOST) ?? 'unknown');
            try {
                $res = self::pushOne($sub, $payload, $cfg);
                if ($res['ok']) {
                    $report['sent']++;
                } else {
                    $report['failed']++;
                    if ($res['status'] === 404 || $res['status'] === 410) {
                        // Subscription expired/revoked — clean up
                        App::db()->prepare('DELETE FROM push_subscriptions WHERE id = ?')->execute([(int)$sub['id']]);
                        $report['expired_removed']++;
                    }
                    error_log(sprintf(
                        '[Stark WebPush] Failed user=%d sub=%d host=%s status=%d err=%s body=%s',
                        $userId,
                        (int)$sub['id'],
                        $host,
                        $res['status'],
                        $res['error'],
                        substr($res['body'], 0, 240)
                    ));
                }
                $report['results'][] = [
                    'id'     => (int)$sub['id'],
                    'host'   => $host,
                    'status' => $res['status'],
                    'ok'     => $res['ok'],
                    'error'  => $res['ok'] ? '' : ($res['error'] ?: trim(substr($res['body'], 0, 180)) ?: ('HTTP ' . $res['status'])),
                ];
            } catch (Throwable $e) {
                $report['failed']++;
                error_log('[Stark WebPush] Exception user=' . $userId . ' host=' . $host . ': ' . $e->getMessage());
                $report['results'][] = [
                    'id'     => (int)$sub['id'],
                    'host'   => $host,
                    'status' => 0,
                    'ok'     => false,
                    'error'  => $e->getMessage(),
                ];
            }
        }
        return $report;
    }

    private static function pushOne(array $sub, string $payload, array $cfg): array
    {
        $endpoint = $sub['endpoint'];
        $parts = parse_url($endpoint);
        $host = (string)($parts['host'] ?? '');
        $audience = ($parts['scheme'] ?? 'https') . '://' . $host . (isset($parts['port']) ? ':' . $parts['port'] : '');

        $jwt = self::createVapidJwt($audience, $cfg['subject'] ?? 'mailto:jarvis@starkindustries.demo', $cfg['public_key'], $cfg['private_key']);
        $encrypted = self::encryptPayload($payload, $sub['p256dh'], $sub['auth']);

        $ch = curl_init($endpoint);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => 6,
            CURLOPT_TIMEOUT        => 12,
            CURLOPT_IPRESOLVE      => CURL_IPRESOLVE_V4,
            CURLOPT_POSTFIELDS     => $encrypted,
            CURLOPT_HTTPHEADER     => [
                'Content-Type: application/octet-stream',
                'Content-Encoding: aes128gcm',
                'TTL: 86400',
                'Urgency: high',
                'Authorization: vapid t=' . $jwt . ', k=' . $cfg['public_key'],
                'Content-Length: ' . strlen($encrypted),
            ],
        ]);
        $respBody = curl_exec($ch);
        $curlErr  = curl_error($ch);
        $status   = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return [
            'ok'     => ($respBody !== false && $status >= 200 && $status < 300),
            'status' => $status,
            'host'   => $host,
            'error'  => $curlErr,
            'body'   => is_string($respBody) ? $respBody : '',
        ];
    }

    private static function createVapidJwt(string $audience, string $subject, string $pubB64, string $privKey): string
    {
        $header = self::base64UrlEncode(json_encode(['typ' => 'JWT', 'alg' => 'ES256'], JSON_UNESCAPED_SLASHES));
        $claims = self::base64UrlEncode(json_encode([
            'aud' => $audience,
            'exp' => time() + 43200,
            'sub' => $subject,
        ], JSON_UNESCAPED_SLASHES));
        $signingInput = $header . '.' . $claims;

        $pem = str_contains($privKey, 'BEGIN')
            ? $privKey
            : self::rawEcToPem(self::base64UrlDecode($pubB64), self::base64UrlDecode($privKey));
        $pkey = openssl_pkey_get_private($pem);
        if (!$pkey) {
            throw new RuntimeException('Invalid VAPID private key.');
        }

        $derSig = '';
        if (!openssl_sign($signingInput, $derSig, $pkey, OPENSSL_ALGO_SHA256)) {
            throw new RuntimeException('Failed signing VAPID JWT.');
        }

        $rawSig = self::derSignatureToRaw($derSig);
        return $signingInput . '.' . self::base64UrlEncode($rawSig);
    }

    /**
     * RFC 8291 (aes128gcm) Payload Encryption
     */
    private static function encryptPayload(string $plaintext, string $userPubB64, string $userAuthB64): string
    {
        $userPub  = self::base64UrlDecode($userPubB64);  // 65 bytes uncompressed (0x04 || X || Y)
        $userAuth = self::base64UrlDecode($userAuthB64); // 16 bytes
        if (strlen($userPub) !== 65 || strlen($userAuth) < 16) {
            throw new RuntimeException('Invalid subscriber push keys.');
        }

        // Ephemeral server P-256 keypair
        $localKey = openssl_pkey_new([
            'curve_name'       => 'prime256v1',
            'private_key_type' => OPENSSL_KEYTYPE_EC,
        ]);
        $localDetails = openssl_pkey_get_details($localKey);
        $localPub = "\x04"
            . str_pad($localDetails['ec']['x'], 32, "\0", STR_PAD_LEFT)
            . str_pad($localDetails['ec']['y'], 32, "\0", STR_PAD_LEFT);

        $userPubPem = self::rawPublicToPem($userPub);
        $userPubKey = openssl_pkey_get_public($userPubPem);
        $sharedSecret = openssl_pkey_derive($userPubKey, $localKey, 32);
        if ($sharedSecret === false) {
            throw new RuntimeException('ECDH key derivation failed.');
        }
        $sharedSecret = str_pad($sharedSecret, 32, "\0", STR_PAD_LEFT);

        $salt = random_bytes(16);

        // IKM = HKDF(salt=userAuth, ikm=sharedSecret, info="WebPush: info\0" || userPub || localPub, len=32)
        $prkKey = hash_hmac('sha256', $sharedSecret, $userAuth, true);
        $keyInfo = "WebPush: info\x00" . $userPub . $localPub . "\x01";
        $ikm = hash_hmac('sha256', $keyInfo, $prkKey, true);

        // PRK = HKDF-Extract(salt, ikm)
        $prk = hash_hmac('sha256', $ikm, $salt, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\x00\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\x00\x01", $prk, true), 0, 12);

        $padded = $plaintext . "\x02"; // Final record delimiter
        $tag = '';
        $ciphertext = openssl_encrypt($padded, 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag, '', 16);
        if ($ciphertext === false) {
            throw new RuntimeException('AES-128-GCM encryption failed.');
        }

        // Content-coding header: salt(16) || rs(4, big-endian 4096) || idlen(1, 65) || keyid(65)
        $header = $salt . pack('N', 4096) . chr(strlen($localPub)) . $localPub;
        return $header . $ciphertext . $tag;
    }

    private static function rawPublicToPem(string $pub65): string
    {
        // SPKI ASN.1 prefix for prime256v1 uncompressed public key (26 bytes)
        $prefix = hex2bin('3059301306072a8648ce3d020106082a8648ce3d030107034200');
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($prefix . $pub65), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    private static function rawEcToPem(string $pub65, string $priv32): string
    {
        // SEC1 EC Private Key DER for prime256v1
        $der = hex2bin('30770201010420') . str_pad($priv32, 32, "\0", STR_PAD_LEFT)
            . hex2bin('a00a06082a8648ce3d030107a144034200') . $pub65;
        return "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
    }

    private static function derSignatureToRaw(string $der): string
    {
        $offset = 2;
        if (ord($der[1]) & 0x80) {
            $offset += (ord($der[1]) & 0x7f);
        }
        $offset++; // 0x02
        $rLen = ord($der[$offset++]);
        $r = substr($der, $offset, $rLen);
        $offset += $rLen + 1; // skip 0x02
        $sLen = ord($der[$offset++]);
        $s = substr($der, $offset, $sLen);

        $r = str_pad(ltrim($r, "\x00"), 32, "\x00", STR_PAD_LEFT);
        $s = str_pad(ltrim($s, "\x00"), 32, "\x00", STR_PAD_LEFT);
        return $r . $s;
    }
}
