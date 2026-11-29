from apscheduler.schedulers.background import BackgroundScheduler

from ..config import get_settings
from .rollover import monthly_job, prune_logs

_sched: BackgroundScheduler | None = None


def start() -> None:
    global _sched
    if not get_settings().scheduler_enabled or _sched:
        return
    _sched = BackgroundScheduler(timezone="Asia/Kolkata")
    _sched.add_job(monthly_job, "cron", day=1, hour=0, minute=30, id="monthly_rollover", replace_existing=True)
    _sched.add_job(prune_logs, "cron", hour=3, minute=17, id="prune_logs", replace_existing=True)
    _sched.start()


def stop() -> None:
    global _sched
    if _sched:
        _sched.shutdown(wait=False)
        _sched = None
