use std::net::ToSocketAddrs;

use url::Url;

pub fn is_allowed_protocol(protocol: &str) -> bool {
    protocol == "http" || protocol == "https"
}

pub fn is_local_host(hostname: &str) -> bool {
    let h = hostname
        .to_lowercase()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .to_string();
    if h == "localhost" || h == "localhost.localdomain" {
        return true;
    }
    if h == "::1" || h == "::" || h == "0:0:0:0:0:0:0:1" {
        return true;
    }
    let parts: Vec<&str> = h.split('.').collect();
    if parts.len() == 4 {
        let nums: Option<Vec<u32>> = parts.iter().map(|p| p.parse::<u32>().ok()).collect();
        if let Some(n) = nums.filter(|v| v.iter().all(|x| *x <= 255)) {
            let (a, b) = (n[0], n[1]);
            if a == 127 || a == 0 || a == 10 {
                return true;
            }
            if a == 169 && b == 254 {
                return true;
            }
            if a == 172 && (16..=31).contains(&b) {
                return true;
            }
            if a == 192 && b == 168 {
                return true;
            }
            if a == 100 && (64..=127).contains(&b) {
                return true;
            }
        }
    }
    if (h.starts_with("fc") || h.starts_with("fd"))
        && h.as_bytes().get(2).is_some_and(u8::is_ascii_hexdigit)
        && h.as_bytes().get(3).is_some_and(u8::is_ascii_hexdigit)
        && h.as_bytes().get(4) == Some(&b':')
    {
        return true;
    }
    if let Some(rest) = h.strip_prefix("::ffff:") {
        return is_local_host(rest);
    }
    false
}

pub fn check_url_safety(raw: &str) -> Option<String> {
    let u = match Url::parse(raw) {
        Ok(v) => v,
        Err(_) => return Some("malformed url".to_string()),
    };
    if !is_allowed_protocol(u.scheme()) {
        return Some(format!("protocol not allowed: {}:", u.scheme()));
    }
    let host = u.host_str().unwrap_or("");
    if is_local_host(host) {
        return Some(format!("local/intranet host: {host}"));
    }
    None
}

pub fn assert_resolved_host_public(hostname: &str) -> Result<(), crate::error::AppError> {
    if hostname.parse::<std::net::IpAddr>().is_ok() {
        return Ok(());
    }
    match (hostname, 0).to_socket_addrs() {
        Ok(addrs) => {
            for addr in addrs {
                let ip = addr.ip().to_string();
                if is_local_host(&ip) {
                    return Err(crate::error::AppError::new(
                        "WEB_BLOCKED",
                        format!("域名解析到本机/内网地址：{ip}"),
                    )
                    .with_param("reason", ip));
                }
            }
            Ok(())
        }
        Err(_) => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_local_and_private_targets() {
        for h in [
            "localhost", "127.0.0.1", "10.1.2.3", "169.254.169.254", "172.16.0.1",
            "172.31.255.255", "192.168.1.1", "100.64.0.1", "0.0.0.0", "[::1]",
        ] {
            assert!(is_local_host(h), "should block {h}");
        }
        for h in ["8.8.8.8", "172.32.0.1", "example.com", "api.tavily.com"] {
            assert!(!is_local_host(h), "should allow {h}");
        }
    }

    #[test]
    fn url_policy() {
        assert_eq!(check_url_safety("not a url"), Some("malformed url".to_string()));
        assert!(check_url_safety("file:///C:/Windows/win.ini").unwrap().contains("protocol not allowed"));
        assert!(check_url_safety("http://127.0.0.1:8080/admin").unwrap().contains("local/intranet"));
        assert_eq!(check_url_safety("https://example.com/a?q=1"), None);
    }
}
