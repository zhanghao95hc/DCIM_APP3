using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace DCIMLab
{
    internal sealed partial class Studio
    {
        async Task Condition(string expression,string description)
        {
            string last="";
            for(int i=0;i<140;i++)
            {
                last = await browser.CoreWebView2.ExecuteScriptAsync("!!("+expression+")");
                if (last=="true") return;
                await Task.Delay(100);
            }
            throw new Exception(description+" timeout, last value "+last);
        }
        async Task ClickControl(string title)
        {
            var exact="Array.from(document.querySelectorAll('button')).find(function(b){return !b.disabled && (b.getAttribute('aria-label')==='"+
                 title+"' || b.innerText.trim()==='"+title+"')})";
            await Condition(exact,title);
            await browser.CoreWebView2.ExecuteScriptAsync(exact+".click()");
            await Task.Delay(125);
        }
        async Task CaptureFrame(string name)
        {
            await Task.Delay(180);
            using (var stream=new FileStream(Path.Combine(Bootstrap.QA,name+".png"),FileMode.Create,FileAccess.Write))
                await browser.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream);
        }
        async Task ValidatePackage()
        {
            // Fixed UI self-check, no script arguments or raw project writes.
            var log=new StringBuilder();
            Exception failure=null;
            try
            {
                var web=browser.CoreWebView2;
                log.AppendLine("WebView2 "+environment.BrowserVersionString);
                await Condition("document.querySelector('[data-testid=gap]')?.innerText.includes('14.439')","cold launch");
                log.AppendLine(await web.ExecuteScriptAsync("JSON.stringify({width:innerWidth,height:innerHeight,scale:devicePixelRatio})"));
                await CaptureFrame("lab");
                log.AppendLine("cold launch 14.439 ns");
                await ClickControl("B +6 拍");
                await Condition("document.querySelector('[data-testid=gap]').innerText.includes('0.195')","crossover");
                await ClickControl("原排程");
                await ClickControl("安排验证");
                await ClickControl("寻找反转条件");
                await Condition("document.querySelector('[aria-label=反转条件]')?.innerText.includes('405.487')","local thresholds");
                await ClickControl("取消");
                await ClickControl("架构探索");
                await Condition("document.querySelector('main svg') && document.body.innerText.includes('反例扫描')","scan");
                await CaptureFrame("scan");
                await ClickControl("数值验证");
                await Condition("document.body.innerText.includes('独立抽样') && document.querySelectorAll('main .metric-row').length>=2","module worker");
                await ClickControl("导入向量或轨迹");
                await ClickControl("打开整数对拍示例");
                await ClickControl("载入对拍轨迹");
                await Condition("document.body.innerText.includes('差异位 2，最低')","integer RTL comparison");
                await ClickControl("移除轨迹");
                log.AppendLine("frequency thresholds, independent RTL first differing bit passed");
                await ClickControl("映射核对");
                await Condition("document.body.innerText.includes('全量输出一致')","mapping");
                log.AppendLine("time reversal, scan, module worker and mapping passed");
                await ClickControl("文献对照");
                await Condition("document.querySelectorAll('.paper-select').length>0 && document.body.innerText.includes('公开书目')","local catalog");
                log.AppendLine(await web.ExecuteScriptAsync("Array.from(document.querySelectorAll('main .tabs button')).map(b=>b.innerText).join(' / ')"));
                await ClickControl("载入教学工作点");
                await Condition("document.body.innerText.includes('合成工作点')","synthetic operating points");
                await ClickControl("返回公开书目");
                await Condition("document.querySelectorAll('.paper-select').length>0","public metadata");
                await ClickControl("宏实验室");
                await ClickControl("保存实验");await ClickControl("保存快照");
                await Condition("!document.documentElement.hasAttribute('data-saving')","local storage");
                web.Reload();
                await Task.Delay(650);
                await Condition("document.querySelector('[data-testid=gap]')","reload");
                if (await web.ExecuteScriptAsync("document.querySelector('.store-issue')!==null")=="true") throw new Exception("Reopening local database failed");
                await ClickControl("实验记录");
                await Condition("document.body.innerText.includes('已存实验 · 1')","persistent snapshot");
                await ClickControl("导入");await ClickControl("打开RTL 波形示例");
                await ClickControl("关联历史实验");await ClickControl("关联并复核");
                await Condition("document.body.innerText.includes('结论改变')","matched review");
                await CaptureFrame("review");
                log.AppendLine("IndexedDB reopen, VCD and revised decision passed");
                await ClickControl("用复核值另开草稿");await ClickControl("载入新草稿");
                await Condition("document.querySelector('[data-testid=gap]')?.innerText.includes('0.195')","new draft");
                await ClickControl("导出报告");
                await Condition("document.getElementById('print-target')","print report");
                var requestedAt=DateTime.UtcNow.AddSeconds(-1);
                await ClickControl("下载复现包");
                var zip=Path.Combine(Bootstrap.QA,"test-download.zip");
                bool wait=true;
                for(int k=0;k<120&&wait;k++)
                {
                    await Task.Delay(100);
                    if(File.Exists(zip)&&new FileInfo(zip).Length>1000&&File.GetLastWriteTimeUtc(zip)>=requestedAt)
                    {
                        try {using (var f=File.Open(zip,FileMode.Open,FileAccess.Read,FileShare.None)) wait=false;}
                        catch(IOException) { }
                    }
                }
                if (wait)throw new Exception("Reproduction package not received");
                await SavePdf();
                log.AppendLine("reproduction ZIP and PDF completed");
                if (await web.ExecuteScriptAsync("document.querySelector('.store-issue')===null")!="true")
                    throw new Exception("storage failure");
                Bootstrap.ExitCode=0;
                log.AppendLine("PASS");
                File.WriteAllText(Path.Combine(Bootstrap.QA,"result.txt"),log.ToString(),Encoding.UTF8);
                Close();
            }
            catch(Exception e) { failure=e; }
            if (failure!=null)
            {
                string body="load failure";
                try { body=await browser.CoreWebView2.ExecuteScriptAsync("document.body.innerText.slice(0,1700)"); await CaptureFrame("error"); }
                catch { }
                throw new Exception(log.ToString()+"\n"+body,failure);
            }
        }
    }
}
