#!/usr/bin/env python3
"""Respaldo V5. Ejecutar en servidor privado, nunca en el navegador ni con secretos en Git.
No se activa hasta configurar destino, credenciales, herramientas y probar restauración.
"""
import hashlib
import os
import pathlib
import shutil
import smtplib
import ssl
import subprocess
import sys
import tarfile
import tempfile
from datetime import datetime, timezone, timedelta
from email.message import EmailMessage

def required(env, name):
    value = env.get(name, "").strip()
    if not value:
        raise RuntimeError("Falta configuración: " + name)
    return value

def settings(env):
    return {key: required(env, key) for key in (
        "PGHOST", "PGUSER", "PGDATABASE", "PGPASSWORD", "BACKUP_DIR",
        "BACKUP_AGE_RECIPIENT", "STORAGE_S3_ENDPOINT", "STORAGE_BUCKETS",
        "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "BACKUP_FROM", "BACKUP_TO"
    )}

def command(args, env):
    # No mostrar stderr ni comandos completos: pueden contener información privada.
    result = subprocess.run(args, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
    if result.returncode:
        raise RuntimeError("Falló la herramienta " + pathlib.Path(args[0]).name)

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024*1024), b""):
            h.update(chunk)
    return h.hexdigest()

def manifest(root):
    return "\n".join(digest(p)+"  "+p.relative_to(root).as_posix() for p in sorted(root.rglob("*")) if p.is_file())+"\n"

def make_message(env, subject, body, attachment=None):
    msg = EmailMessage()
    msg["From"] = required(env,"BACKUP_FROM")
    msg["To"] = required(env,"BACKUP_TO")
    msg["Subject"] = subject
    msg.set_content(body)
    if attachment:
        max_bytes = int(env.get("BACKUP_EMAIL_MAX_BYTES","18000000"))
        if attachment.stat().st_size > max_bytes:
            raise RuntimeError("Respaldo supera límite del adjunto; copia cifrada conservada")
        msg.add_attachment(attachment.read_bytes(), maintype="application", subtype="octet-stream", filename=attachment.name)
    return msg

def send(env, msg):
    with smtplib.SMTP_SSL(required(env,"SMTP_HOST"), int(env.get("SMTP_PORT","465")), context=ssl.create_default_context(), timeout=45) as smtp:
        smtp.login(required(env,"SMTP_USER"),required(env,"SMTP_PASSWORD"))
        smtp.send_message(msg)

def prune(root, now, days=30):
    cutoff = now-timedelta(days=days)
    for path in root.glob("keiko-*.tar.gz.age"):
        if path.is_file() and datetime.fromtimestamp(path.stat().st_mtime,timezone.utc)<cutoff:
            path.unlink()

def run(env):
    cfg=settings(env)
    root=pathlib.Path(cfg["BACKUP_DIR"]);root.mkdir(parents=True,exist_ok=True,mode=0o700)
    now=datetime.now(timezone.utc);stamp=now.strftime("%Y%m%dT%H%M%SZ")
    final=root/("keiko-"+stamp+".tar.gz.age")
    if final.exists(): raise RuntimeError("Respaldo con ese identificador ya existe")
    child_env={**env,"PGSSLMODE":"verify-full","AWS_PAGER":""}
    with tempfile.TemporaryDirectory(prefix="keiko-private-") as temp:
        work=pathlib.Path(temp)/"snapshot";work.mkdir(mode=0o700)
        command(["pg_dump","--format=custom","--file",str(work/"database.dump"),"--no-owner","--no-acl"],child_env)
        if not (work/"database.dump").stat().st_size:raise RuntimeError("Copia de base vacía")
        command(["pg_restore","--list",str(work/"database.dump")],child_env)
        storage=work/"storage";storage.mkdir()
        buckets=[b.strip() for b in cfg["STORAGE_BUCKETS"].split(",") if b.strip()]
        if not buckets:raise RuntimeError("No se configuraron buckets")
        for bucket in buckets:
            if not all(x.isalnum() or x in "-_." for x in bucket) or bucket in (".",".."):raise RuntimeError("Nombre de bucket inválido")
            dest=storage/bucket;dest.mkdir()
            command(["aws","--endpoint-url",cfg["STORAGE_S3_ENDPOINT"],"s3","sync","s3://"+bucket,str(dest),"--no-progress"],child_env)
        (work/"SHA256SUMS").write_text(manifest(work),encoding="utf-8")
        archive=pathlib.Path(temp)/"backup.tar.gz"
        with tarfile.open(archive,"w:gz") as out:out.add(work,arcname="keiko")
        staged=root/(final.name+".partial")
        try:
            command(["age","-r",cfg["BACKUP_AGE_RECIPIENT"],"-o",str(staged),str(archive)],child_env)
            if not staged.stat().st_size:raise RuntimeError("Copia cifrada vacía")
            staged.chmod(0o600);staged.replace(final)
        finally:
            if staged.exists():staged.unlink()
    try:
        send(env,make_message(env,"Sushi Keiko - respaldo diario","Respaldo cifrado. SHA256: "+digest(final),final))
    except Exception:
        # Conservar la copia aunque falle el correo. El siguiente intento no borra esta copia.
        raise RuntimeError("Respaldo conservado; no se confirmó entrega por correo") from None
    prune(root,now)
    return final

if __name__=="__main__":
    try:
        run(dict(os.environ))
        print("Respaldo cifrado generado y enviado al servidor SMTP.")
    except Exception:
        try:send(dict(os.environ),make_message(dict(os.environ),"Sushi Keiko - alerta de respaldo","No se completó el proceso diario. Revisar servidor privado y última copia conservada."))
        except Exception:pass
        print("Error en respaldo diario; revisar configuración privada.",file=sys.stderr)
        sys.exit(1)
